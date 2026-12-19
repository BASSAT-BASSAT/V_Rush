import type { RecipeStep } from './recipeStorage'

export const RUN_HISTORY_SCHEMA = 'vrush-run-history-v1' as const
const KEY = 'vrush-run-history-v1'
export const RUN_HISTORY_LIMIT = 25

export interface RunHistoryEntry {
  id: string
  at: string
  input: { name: string; size: number; type: string; sha256: string }
  steps: RecipeStep[]
  output: { width: number; height: number; mime: string; lastKind: string }
  totalMs: number
  warnings: string[]
  detections: number
  cached: boolean
  /** Tiny JPEG data URL of the output for the history list. */
  thumbnail: string | null
}

export function listRunHistory(): RunHistoryEntry[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || '[]')
    return Array.isArray(raw) ? (raw as RunHistoryEntry[]).filter((e) => e && typeof e.id === 'string') : []
  } catch {
    return []
  }
}

function write(entries: RunHistoryEntry[]): void {
  // Drop the oldest entries until it fits (thumbnails make storage the binding limit).
  let next = entries.slice(0, RUN_HISTORY_LIMIT)
  while (next.length > 0) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next))
      return
    } catch {
      next = next.slice(0, -1)
    }
  }
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // storage blocked
  }
}

export function addRunHistory(entry: RunHistoryEntry): RunHistoryEntry[] {
  const next = [entry, ...listRunHistory().filter((e) => e.id !== entry.id)]
  write(next)
  return next.slice(0, RUN_HISTORY_LIMIT)
}

export function removeRunHistory(id: string): RunHistoryEntry[] {
  const next = listRunHistory().filter((e) => e.id !== id)
  write(next)
  return next
}

export function clearRunHistory(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // storage blocked
  }
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Downscale an image data URL to a small JPEG for storage. */
export async function makeThumbnail(src: string, maxPx = 96): Promise<string | null> {
  try {
    const img = new Image()
    img.src = src
    await img.decode()
    const ratio = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch {
    return null
  }
}

export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** Run history as a single report (the per-run manifest shape, collected). */
export function runHistoryReport(entries: RunHistoryEntry[]) {
  return {
    schema: RUN_HISTORY_SCHEMA,
    exported_at: new Date().toISOString(),
    runs: entries.map((entry) => ({ ...entry, thumbnail: undefined })),
  }
}
