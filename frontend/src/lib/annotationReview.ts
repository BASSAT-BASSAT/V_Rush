import type { AnnotationBox, VideoAnnotationProject } from '../types/annotate'
import { newBoxId } from './reidHelpers'

export interface ReviewIssue {
  kind: 'empty-frame' | 'tiny-box' | 'low-confidence' | 'track-gap'
  frameArrayIndex: number
  boxId?: string
  reidId?: string
  detail: string
}

export interface ReviewSummary {
  classCounts: Array<{ className: string; boxes: number; masks: number }>
  framesAnnotated: number
  issues: ReviewIssue[]
  /** Identities with frames missing between their first and last appearance. */
  gappyTracks: Array<{ reidId: string; missing: number; first: number; last: number }>
}

export const TINY_BOX_PX = 12
export const TINY_BOX_AREA_FRACTION = 0.0005
export const LOW_CONFIDENCE = 0.4

/** Dataset health: class balance, empty frames, tiny or doubtful boxes, and broken tracks. */
export function reviewProject(project: VideoAnnotationProject): ReviewSummary {
  const counts = new Map<string, { boxes: number; masks: number }>()
  const issues: ReviewIssue[] = []
  const appearances = new Map<string, number[]>()

  project.frames.forEach((frame, fi) => {
    if (frame.boxes.length === 0 && frame.segmentations.length === 0) {
      issues.push({ kind: 'empty-frame', frameArrayIndex: fi, detail: `Frame ${fi + 1} has no labels` })
    }
    const frameArea = Math.max(1, frame.width * frame.height)
    for (const box of frame.boxes) {
      const c = counts.get(box.className) ?? { boxes: 0, masks: 0 }
      c.boxes++
      counts.set(box.className, c)
      const w = box.bbox[2] - box.bbox[0]
      const h = box.bbox[3] - box.bbox[1]
      if (w < TINY_BOX_PX || h < TINY_BOX_PX || (w * h) / frameArea < TINY_BOX_AREA_FRACTION) {
        issues.push({ kind: 'tiny-box', frameArrayIndex: fi, boxId: box.id, detail: `${box.className} ${Math.round(w)}×${Math.round(h)} px` })
      }
      if (box.confidence !== null && box.confidence < LOW_CONFIDENCE && box.source === 'yolo26') {
        issues.push({ kind: 'low-confidence', frameArrayIndex: fi, boxId: box.id, detail: `${box.className} ${(box.confidence * 100).toFixed(0)}%` })
      }
      const list = appearances.get(box.reidId) ?? []
      if (list.at(-1) !== fi) list.push(fi)
      appearances.set(box.reidId, list)
    }
    for (const seg of frame.segmentations) {
      const c = counts.get(seg.className) ?? { boxes: 0, masks: 0 }
      c.masks++
      counts.set(seg.className, c)
    }
  })

  const gappyTracks: ReviewSummary['gappyTracks'] = []
  for (const [reidId, frames] of appearances) {
    if (frames.length < 2) continue
    const first = frames[0]
    const last = frames.at(-1)!
    const missing = last - first + 1 - frames.length
    if (missing > 0) {
      gappyTracks.push({ reidId, missing, first, last })
      for (let i = 1; i < frames.length; i++) {
        if (frames[i] - frames[i - 1] > 1) {
          issues.push({
            kind: 'track-gap',
            frameArrayIndex: frames[i - 1] + 1,
            reidId,
            detail: `${project.identities[reidId]?.displayName ?? reidId}: missing on ${frames[i] - frames[i - 1] - 1} frame(s)`,
          })
        }
      }
    }
  }

  return {
    classCounts: [...counts.entries()]
      .map(([className, c]) => ({ className, ...c }))
      .sort((a, b) => b.boxes + b.masks - (a.boxes + a.masks)),
    framesAnnotated: project.frames.filter((f) => f.boxes.length + f.segmentations.length > 0).length,
    issues,
    gappyTracks: gappyTracks.sort((a, b) => b.missing - a.missing),
  }
}

/**
 * Fill frames between keyframes of one identity with linearly interpolated boxes.
 * Only fills frames where that identity has no box; never overwrites user boxes.
 */
export function interpolateTrack(
  project: VideoAnnotationProject,
  reidId: string,
): { project: VideoAnnotationProject; added: number } {
  const keyframes: Array<{ fi: number; box: AnnotationBox }> = []
  project.frames.forEach((frame, fi) => {
    const box = frame.boxes.find((b) => b.reidId === reidId)
    if (box) keyframes.push({ fi, box })
  })
  if (keyframes.length < 2) return { project, added: 0 }

  const additions = new Map<number, AnnotationBox>()
  for (let k = 1; k < keyframes.length; k++) {
    const a = keyframes[k - 1]
    const b = keyframes[k]
    const span = b.fi - a.fi
    if (span < 2) continue
    const ta = project.frames[a.fi].timestampSec
    const tb = project.frames[b.fi].timestampSec
    for (let fi = a.fi + 1; fi < b.fi; fi++) {
      // Interpolate in time when timestamps are usable, else by frame position.
      const t = tb > ta ? (project.frames[fi].timestampSec - ta) / (tb - ta) : (fi - a.fi) / span
      const lerp = (i: number) => a.box.bbox[i] + (b.box.bbox[i] - a.box.bbox[i]) * t
      additions.set(fi, {
        id: newBoxId(),
        className: a.box.className,
        reidId,
        bbox: [lerp(0), lerp(1), lerp(2), lerp(3)],
        confidence: null,
        source: 'interpolated',
        caption: '',
      })
    }
  }
  if (additions.size === 0) return { project, added: 0 }
  return {
    project: {
      ...project,
      frames: project.frames.map((frame, fi) => {
        const box = additions.get(fi)
        return box ? { ...frame, boxes: [...frame.boxes, box] } : frame
      }),
      updatedAt: new Date().toISOString(),
    },
    added: additions.size,
  }
}

export interface SearchHit {
  frameArrayIndex: number
  kind: 'identity' | 'frame' | 'object' | 'mask' | 'project'
  label: string
  snippet: string
  score: number
  boxId?: string
  reidId?: string
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
}

/** Share of query tokens found (prefix match) in the text. */
function scoreText(queryTokens: string[], text: string): number {
  if (!text) return 0
  const words = tokens(text)
  if (words.length === 0) return 0
  const hits = queryTokens.filter((q) => words.some((w) => w.startsWith(q))).length
  return hits / queryTokens.length
}

/**
 * Text search over captions, tags, identity names and classes ("person in red jacket").
 * Keyword-based: a CLIP-style image–text model would not fit the deployment, so this
 * finds what annotators wrote. Results are ranked and point at the frame to open.
 */
export function searchAnnotations(project: VideoAnnotationProject, query: string, limit = 30): SearchHit[] {
  const q = tokens(query)
  if (q.length === 0) return []
  const hits: SearchHit[] = []

  for (const ident of Object.values(project.identities)) {
    const score = scoreText(q, `${ident.displayName} ${ident.className} ${ident.caption}`)
    if (score === 0) continue
    const first = project.frames.findIndex((f) => f.boxes.some((b) => b.reidId === ident.id) || f.segmentations.some((s) => s.reidId === ident.id))
    if (first < 0) continue
    const box = project.frames[first].boxes.find((b) => b.reidId === ident.id)
    hits.push({ frameArrayIndex: first, kind: 'identity', label: ident.displayName, snippet: ident.caption || ident.className, score: score + 0.1, reidId: ident.id, boxId: box?.id })
  }
  project.frames.forEach((frame, fi) => {
    const fs = scoreText(q, `${frame.caption} ${frame.tags.join(' ')}`)
    if (fs > 0) hits.push({ frameArrayIndex: fi, kind: 'frame', label: `Frame ${fi + 1}`, snippet: frame.caption || frame.tags.join(', '), score: fs })
    for (const box of frame.boxes) {
      const bs = scoreText(q, `${box.caption} ${box.className}`)
      if (bs > 0 && box.caption) hits.push({ frameArrayIndex: fi, kind: 'object', label: box.className, snippet: box.caption, score: bs, boxId: box.id, reidId: box.reidId })
    }
    for (const seg of frame.segmentations) {
      const ss = scoreText(q, seg.caption)
      if (ss > 0) hits.push({ frameArrayIndex: fi, kind: 'mask', label: seg.className, snippet: seg.caption, score: ss })
    }
  })
  const ps = scoreText(q, `${project.imageCaption} ${project.tags.join(' ')}`)
  if (ps > 0) hits.push({ frameArrayIndex: 0, kind: 'project', label: project.videoName, snippet: project.imageCaption, score: ps * 0.9 })

  return hits.sort((a, b) => b.score - a.score || a.frameArrayIndex - b.frameArrayIndex).slice(0, limit)
}
