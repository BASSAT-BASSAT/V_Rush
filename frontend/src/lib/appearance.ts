import type { AnnotationBox, ReIdIdentity } from '../types/annotate'
import { boxIoU, createIdentity, newBoxId } from './reidHelpers'

/**
 * Appearance-aware Re-ID, entirely in the browser (no embedding model, so nothing
 * is added to the server bundle). Each box gets a colour descriptor: an HSV histogram
 * of its upper and lower halves (clothing colours separate people well at
 * surveillance distances). Matching combines box overlap with descriptor similarity,
 * and can recover identities that were occluded for a few frames.
 */

const HUE_BINS = 8
const SAT_BINS = 2
/** Low-saturation pixels have unreliable hue: bin them by brightness instead. */
const GRAY_BINS = 3
const REGION_BINS = HUE_BINS * SAT_BINS + GRAY_BINS
export const DESCRIPTOR_LENGTH = REGION_BINS * 2

export type Descriptor = Float32Array

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
    if (h < 0) h += 1
  }
  return [h, max === 0 ? 0 : d / max, max / 255]
}

/** Colour descriptor of ``bbox`` (pixel coords of an RGBA buffer ``width``×``height``). L1-normalised per half. */
export function colorDescriptor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  bbox: [number, number, number, number],
): Descriptor {
  const out = new Float32Array(DESCRIPTOR_LENGTH)
  // Shrink the box 10% horizontally to drop background at the edges.
  const bw = bbox[2] - bbox[0]
  const x1 = Math.max(0, Math.floor(bbox[0] + bw * 0.1))
  const x2 = Math.min(width, Math.ceil(bbox[2] - bw * 0.1))
  const y1 = Math.max(0, Math.floor(bbox[1]))
  const y2 = Math.min(height, Math.ceil(bbox[3]))
  if (x2 <= x1 || y2 <= y1) return out
  const mid = (y1 + y2) / 2
  // Sample at most ~4k pixels per box.
  const step = Math.max(1, Math.floor(Math.sqrt(((x2 - x1) * (y2 - y1)) / 4096)))
  const totals = [0, 0]
  for (let y = y1; y < y2; y += step) {
    const region = y < mid ? 0 : 1
    for (let x = x1; x < x2; x += step) {
      const i = (y * width + x) * 4
      const [h, s, v] = rgbToHsv(data[i], data[i + 1], data[i + 2])
      let bin: number
      if (s < 0.2 || v < 0.15) {
        bin = HUE_BINS * SAT_BINS + Math.min(GRAY_BINS - 1, Math.floor(v * GRAY_BINS))
      } else {
        bin = Math.min(HUE_BINS - 1, Math.floor(h * HUE_BINS)) * SAT_BINS + (s < 0.55 ? 0 : 1)
      }
      out[region * REGION_BINS + bin] += 1
      totals[region] += 1
    }
  }
  for (let r = 0; r < 2; r++) {
    if (totals[r] === 0) continue
    for (let k = 0; k < REGION_BINS; k++) out[r * REGION_BINS + k] /= totals[r]
  }
  return out
}

/** Bhattacharyya coefficient averaged over the two halves: 1 = identical colour distribution. */
export function descriptorSimilarity(a: Descriptor, b: Descriptor): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.sqrt(a[i] * b[i])
  return sum / 2
}

export interface DetectionWithAppearance {
  bbox: [number, number, number, number]
  className: string
  confidence: number
  descriptor: Descriptor | null
}

export interface TrackReference {
  reidId: string
  className: string
  bbox: [number, number, number, number]
  /** 1 = the previous sampled frame; larger = the identity was last seen longer ago. */
  framesAgo: number
  descriptor: Descriptor | null
}

export interface AppearanceMatchOptions {
  /** Weight of IoU vs. appearance for references from the previous frame. */
  iouWeight?: number
  /** Minimum combined score to accept a match. */
  minScore?: number
  /** Appearance similarity needed to re-identify someone not seen in the previous frame. */
  reacquireSimilarity?: number
}

export function matchScore(det: DetectionWithAppearance, ref: TrackReference, options: AppearanceMatchOptions = {}): number {
  if (det.className !== ref.className) return 0
  const iouWeight = options.iouWeight ?? 0.5
  const app = det.descriptor && ref.descriptor ? descriptorSimilarity(det.descriptor, ref.descriptor) : null
  if (ref.framesAgo <= 1) {
    const iou = boxIoU(det.bbox, ref.bbox)
    // Without descriptors, fall back to the classic IoU tracker.
    if (app === null) return iou
    return iouWeight * iou + (1 - iouWeight) * app
  }
  // Older references: positions are stale, so rely on appearance, decayed with age.
  if (app === null || app < (options.reacquireSimilarity ?? 0.82)) return 0
  return app * Math.pow(0.93, ref.framesAgo - 1)
}

/** Greedy best-first assignment (good enough at annotation scale and easy to reason about). */
export function assignWithAppearance(
  dets: DetectionWithAppearance[],
  refs: TrackReference[],
  identities: Record<string, ReIdIdentity>,
  defaultClass: string,
  options: AppearanceMatchOptions = {},
): { boxes: AnnotationBox[]; identities: Record<string, ReIdIdentity>; reacquired: number } {
  const minScore = options.minScore ?? 0.4
  const pairs: Array<{ d: number; r: number; score: number }> = []
  dets.forEach((det, d) =>
    refs.forEach((ref, r) => {
      const score = matchScore(det, ref, options)
      if (score >= minScore) pairs.push({ d, r, score })
    }),
  )
  pairs.sort((a, b) => b.score - a.score)
  const detTaken = new Map<number, number>()
  const idTaken = new Set<string>()
  for (const p of pairs) {
    if (detTaken.has(p.d) || idTaken.has(refs[p.r].reidId)) continue
    detTaken.set(p.d, p.r)
    idTaken.add(refs[p.r].reidId)
  }

  let nextIdentities = { ...identities }
  let reacquired = 0
  const boxes = dets.map((det, d) => {
    const r = detTaken.get(d)
    let reidId: string
    if (r !== undefined) {
      reidId = refs[r].reidId
      if (refs[r].framesAgo > 1) reacquired++
    } else {
      const ident = createIdentity(det.className || defaultClass, nextIdentities)
      nextIdentities = { ...nextIdentities, [ident.id]: ident }
      reidId = ident.id
    }
    return {
      id: newBoxId(),
      className: (det.className || defaultClass).toLowerCase(),
      reidId,
      bbox: det.bbox,
      confidence: det.confidence,
      source: 'yolo26' as const,
      caption: '',
    }
  })
  return { boxes, identities: nextIdentities, reacquired }
}

// ---- pixel access (browser only) -------------------------------------------------------------

/** Analysis resolution: descriptors are colour statistics, so a small copy is plenty. */
const ANALYSIS_MAX_PX = 480
const frameCache = new Map<string, Promise<{ data: Uint8ClampedArray; width: number; height: number; scale: number }>>()

export function loadFramePixels(url: string) {
  let job = frameCache.get(url)
  if (!job) {
    job = (async () => {
      const blob = await (await fetch(url)).blob()
      const bitmap = await createImageBitmap(blob)
      try {
        const scale = Math.min(1, ANALYSIS_MAX_PX / Math.max(bitmap.width, bitmap.height))
        const w = Math.max(1, Math.round(bitmap.width * scale))
        const h = Math.max(1, Math.round(bitmap.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('Canvas unavailable')
        ctx.drawImage(bitmap, 0, 0, w, h)
        return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h, scale }
      } finally {
        bitmap.close()
      }
    })()
    frameCache.set(url, job)
    // Bound memory: frames are small, but long videos have many.
    if (frameCache.size > 48) frameCache.delete(frameCache.keys().next().value as string)
    job.catch(() => frameCache.delete(url))
  }
  return job
}

export async function descriptorForBox(url: string, bbox: [number, number, number, number]): Promise<Descriptor | null> {
  try {
    const px = await loadFramePixels(url)
    const s = px.scale
    return colorDescriptor(px.data, px.width, px.height, [bbox[0] * s, bbox[1] * s, bbox[2] * s, bbox[3] * s])
  } catch {
    return null
  }
}
