/// <reference lib="webworker" />
import { computeStatsFromImageData, diffImageData } from '../lib/pixelMath'

/**
 * Heavy per-pixel work (histograms, A/B difference maps) off the main thread,
 * so dragging sliders and the canvas stay responsive on large images.
 */
export type PixelRequest =
  | { id: number; kind: 'stats'; blob: Blob; maxDim: number }
  | { id: number; kind: 'diff'; a: Blob; b: Blob; maxDim: number; gain?: number }

async function decode(blob: Blob, maxDim: number, size?: { w: number; h: number }) {
  const bitmap = await createImageBitmap(blob)
  try {
    const ratio = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = size?.w ?? Math.max(1, Math.round(bitmap.width * ratio))
    const h = size?.h ?? Math.max(1, Math.round(bitmap.height * ratio))
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('OffscreenCanvas 2D unavailable')
    ctx.drawImage(bitmap, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h)
  } finally {
    bitmap.close()
  }
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = async (event: MessageEvent<PixelRequest>) => {
  const msg = event.data
  try {
    if (msg.kind === 'stats') {
      const img = await decode(msg.blob, msg.maxDim)
      ctx.postMessage({ id: msg.id, ok: true, result: computeStatsFromImageData(img.data, img.width, img.height) })
      return
    }
    const a = await decode(msg.a, msg.maxDim)
    // Resample B onto A's grid so different output sizes can still be compared.
    const b = await decode(msg.b, msg.maxDim, { w: a.width, h: a.height })
    const diff = diffImageData(a.data, b.data, a.width, a.height, { gain: msg.gain })
    ctx.postMessage({ id: msg.id, ok: true, result: diff }, [diff.heatmap.buffer])
  } catch (error) {
    ctx.postMessage({ id: msg.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
