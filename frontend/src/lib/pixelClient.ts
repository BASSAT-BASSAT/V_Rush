import type { ImageStats } from '../types/cv'
import { computeStatsFromImageData, diffImageData, type DiffResult } from './pixelMath'

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

let worker: Worker | null = null
let workerBroken = false
let nextId = 1
const pending = new Map<number, Pending>()

function supportsWorker(): boolean {
  return (
    !workerBroken &&
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  )
}

function getWorker(): Worker | null {
  if (!supportsWorker()) return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('../workers/pixelWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const job = pending.get(event.data.id)
      if (!job) return
      pending.delete(event.data.id)
      if (event.data.ok) job.resolve(event.data.result)
      else job.reject(new Error(event.data.error || 'Worker failed'))
    }
    worker.onerror = () => {
      // Fall back to the main thread for this session and fail any in-flight jobs.
      workerBroken = true
      worker?.terminate()
      worker = null
      for (const job of pending.values()) job.reject(new Error('Pixel worker crashed'))
      pending.clear()
    }
    return worker
  } catch {
    workerBroken = true
    return null
  }
}

function callWorker<T>(message: Record<string, unknown>): Promise<T> | null {
  const w = getWorker()
  if (!w) return null
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
    w.postMessage({ ...message, id })
  })
}

async function decodeOnMain(source: Blob, maxDim: number, size?: { w: number; h: number }): Promise<ImageData> {
  const url = URL.createObjectURL(source)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
    const w = size?.w ?? Math.max(1, Math.round(img.naturalWidth * ratio))
    const h = size?.h ?? Math.max(1, Math.round(img.naturalHeight * ratio))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    ctx.drawImage(img, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Image statistics computed in a Web Worker when available (main-thread fallback). */
export async function statsInWorker(source: Blob, maxDim = 1024): Promise<ImageStats> {
  const job = callWorker<ImageStats>({ kind: 'stats', blob: source, maxDim })
  if (job) {
    try {
      return await job
    } catch {
      // fall through to main thread
    }
  }
  const img = await decodeOnMain(source, maxDim)
  return computeStatsFromImageData(img.data, img.width, img.height)
}

/** Difference heatmap + metrics between two images (B is resampled onto A's size). */
export async function diffInWorker(a: Blob, b: Blob, maxDim = 1024, gain = 4): Promise<DiffResult> {
  const job = callWorker<DiffResult>({ kind: 'diff', a, b, maxDim, gain })
  if (job) {
    try {
      return await job
    } catch {
      // fall through to main thread
    }
  }
  const ia = await decodeOnMain(a, maxDim)
  const ib = await decodeOnMain(b, maxDim, { w: ia.width, h: ia.height })
  return diffImageData(ia.data, ib.data, ia.width, ia.height, { gain })
}

/** Render an RGBA buffer to a PNG data URL (main thread; cheap for preview sizes). */
export function rgbaToDataUrl(data: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  return canvas.toDataURL('image/png')
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',', 2)
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'image/png'
  const bin = atob(body ?? '')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}
