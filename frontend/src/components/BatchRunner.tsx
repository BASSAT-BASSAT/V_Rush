import { useMemo, useRef, useState } from 'react'
import { Download, Files, RefreshCw, Square } from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import { processImage } from '../api/cv'
import type { ProcessResponse } from '../types/cv'

interface BatchRunnerProps {
  pipeline: Array<{ op: string; params: Record<string, unknown> }>
  accessToken?: string | null
  disabled?: boolean
}

type BatchStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

interface BatchItem {
  id: string
  file: File
  status: BatchStatus
  result?: ProcessResponse
  error?: string
  elapsedMs?: number
}

function base64Bytes(value: string): Uint8Array {
  const raw = atob(value)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function safeStem(name: string) {
  return name.replace(/\.[^/.]+$/, '').replace(/[^a-z0-9_-]+/gi, '-') || 'image'
}

export function BatchRunner({ pipeline, accessToken, disabled }: BatchRunnerProps) {
  const [items, setItems] = useState<BatchItem[]>([])
  const [running, setRunning] = useState(false)
  const cancelRef = useRef(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const completed = useMemo(() => items.filter((item) => item.status === 'done'), [items])
  const failed = useMemo(() => items.filter((item) => item.status === 'error'), [items])

  const runItems = async (targetIds?: Set<string>) => {
    if (running) return
    cancelRef.current = false
    setRunning(true)
    const snapshot = items.map((item) =>
      !targetIds || targetIds.has(item.id)
        ? { ...item, status: 'queued' as const, error: undefined, result: undefined }
        : item,
    )
    setItems(snapshot)
    for (const item of snapshot) {
      if (targetIds && !targetIds.has(item.id)) continue
      if (cancelRef.current) {
        setItems((current) => current.map((row) => row.id === item.id ? { ...row, status: 'cancelled' } : row))
        continue
      }
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, status: 'running' } : row))
      const started = performance.now()
      try {
        const result = await processImage(item.file, pipeline, accessToken)
        if (cancelRef.current) {
          setItems((current) => current.map((row) => row.id === item.id ? { ...row, status: 'cancelled' } : row))
        } else {
          setItems((current) => current.map((row) =>
            row.id === item.id
              ? { ...row, status: 'done', result, elapsedMs: performance.now() - started }
              : row,
          ))
        }
      } catch (error) {
        setItems((current) => current.map((row) =>
          row.id === item.id
            ? {
                ...row,
                status: 'error',
                error: error instanceof Error ? error.message : 'Processing failed',
                elapsedMs: performance.now() - started,
              }
            : row,
        ))
      }
    }
    setRunning(false)
  }

  const exportZip = () => {
    const entries: Record<string, Uint8Array> = {}
    const createdAt = new Date().toISOString()
    for (const item of completed) {
      if (!item.result) continue
      const stem = safeStem(item.file.name)
      const extension = item.result.mime === 'image/jpeg' ? 'jpg' : item.result.mime === 'image/webp' ? 'webp' : 'png'
      entries[`results/${stem}.${extension}`] = base64Bytes(item.result.image_base64)
      entries[`manifests/${stem}.json`] = strToU8(JSON.stringify({
        schema: 'vrush-run-v1',
        created_at: createdAt,
        input: { name: item.file.name, size: item.file.size, type: item.file.type },
        pipeline,
        output: {
          width: item.result.width,
          height: item.result.height,
          mime: item.result.mime,
          elapsed_ms: item.elapsedMs,
        },
        warnings: item.result.warnings,
        statistics: {
          before: item.result.before_stats ?? null,
          after: item.result.after_stats ?? null,
        },
      }, null, 2))
    }
    entries['recipe.json'] = strToU8(JSON.stringify({ schema: 'vrush-recipe-v1', steps: pipeline }, null, 2))
    const blob = new Blob([zipSync(entries, { level: 6 })], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `v-rush-batch-${createdAt.slice(0, 10)}.zip`
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  return (
    <details className="batch-runner">
      <summary>
        <span><Files size={16} aria-hidden /> Batch runner</span>
        <small>{items.length ? `${completed.length}/${items.length} complete` : 'Process a small image set'}</small>
      </summary>
      <div className="batch-runner__body">
        <p>Run the current recipe over up to 20 images. Jobs execute sequentially to protect the API.</p>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept="image/*"
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []).slice(0, 20)
            setItems(files.map((file) => ({ id: crypto.randomUUID(), file, status: 'queued' })))
            event.currentTarget.value = ''
          }}
        />
        <div className="batch-runner__actions">
          <button type="button" className="btn btn--ghost btn--sm" disabled={running || disabled} onClick={() => inputRef.current?.click()}>
            Choose images
          </button>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={running || disabled || items.length === 0 || pipeline.length === 0}
            onClick={() => void runItems()}
          >
            Run {items.length || ''} image{items.length === 1 ? '' : 's'}
          </button>
          {running && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { cancelRef.current = true }}>
              <Square size={13} aria-hidden /> Cancel after current
            </button>
          )}
          {failed.length > 0 && !running && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void runItems(new Set(failed.map((item) => item.id)))}>
              <RefreshCw size={13} aria-hidden /> Retry failed
            </button>
          )}
          {completed.length > 0 && !running && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={exportZip}>
              <Download size={13} aria-hidden /> Export ZIP
            </button>
          )}
        </div>
        {items.length > 0 && (
          <ul className="batch-runner__list" aria-live="polite">
            {items.map((item) => (
              <li key={item.id} data-status={item.status}>
                <span className="batch-runner__state" aria-hidden />
                <span className="batch-runner__name" title={item.file.name}>{item.file.name}</span>
                <span>{item.status}{item.elapsedMs ? ` · ${Math.round(item.elapsedMs)} ms` : ''}</span>
                {item.error && <small>{item.error}</small>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
