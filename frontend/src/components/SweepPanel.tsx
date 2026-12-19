import { useMemo, useRef, useState } from 'react'
import { SlidersHorizontal, Square } from 'lucide-react'
import { processImage } from '../api/cv'
import { useI18n } from '../i18n/context'
import { MAX_SWEEP_VALUES, sweepValues } from '../lib/sweep'
import type { OpInfo, PipelineStepUI } from '../types/cv'

interface SweepPanelProps {
  file: File | null
  steps: PipelineStepUI[]
  opsById: Map<string, OpInfo>
  accessToken: string | null
  disabled?: boolean
  onApply: (stepKey: string, paramsJson: string) => void
}

interface Cell {
  value: number
  status: 'queued' | 'running' | 'done' | 'error'
  src?: string
  ms?: number
  error?: string
}

function parseParams(json: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(json || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Run one numeric parameter across a range and lay the outputs out as a grid. */
export function SweepPanel({ file, steps, opsById, accessToken, disabled, onApply }: SweepPanelProps) {
  const { t } = useI18n()
  const candidates = useMemo(
    () =>
      steps
        .map((step, index) => {
          const params = parseParams(step.paramsJson)
          const numeric = params ? Object.entries(params).filter(([, v]) => typeof v === 'number').map(([k]) => k) : []
          return { step, index, params, numeric }
        })
        .filter((c) => c.numeric.length > 0),
    [steps],
  )
  const [stepKey, setStepKey] = useState('')
  const [param, setParam] = useState('')
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(9)
  const [count, setCount] = useState(5)
  const [cells, setCells] = useState<Cell[]>([])
  const [running, setRunning] = useState(false)
  const cancelRef = useRef(false)

  const chosen = candidates.find((c) => c.step.key === stepKey) ?? candidates[0]
  const paramName = chosen?.numeric.includes(param) ? param : chosen?.numeric[0] ?? ''
  const currentValue = chosen?.params?.[paramName]
  const integer = typeof currentValue === 'number' && Number.isInteger(currentValue)
  const oddOnly = /ksize|block_size|window/.test(paramName)

  const choose = (key: string) => {
    setStepKey(key)
    const c = candidates.find((x) => x.step.key === key)
    const p = c?.numeric[0] ?? ''
    setParam(p)
    seedRange(c?.params?.[p])
  }

  const seedRange = (value: unknown) => {
    if (typeof value !== 'number') return
    if (value === 0) {
      setFrom(0)
      setTo(10)
    } else {
      setFrom(Number((value / 2).toFixed(3)))
      setTo(Number((value * 2).toFixed(3)))
    }
  }

  const run = async () => {
    if (!file || !chosen || !paramName) return
    const values = sweepValues(from, to, count, integer, oddOnly)
    const base = steps.map((s) => ({ op: s.op, params: parseParams(s.paramsJson) ?? {} }))
    cancelRef.current = false
    setRunning(true)
    setCells(values.map((value) => ({ value, status: 'queued' })))
    // Two at a time: fast enough, and well inside the per-minute rate limit.
    let cursor = 0
    const worker = async () => {
      while (!cancelRef.current) {
        const i = cursor++
        if (i >= values.length) return
        setCells((prev) => prev.map((c, j) => (j === i ? { ...c, status: 'running' } : c)))
        const pipeline = base.map((s, j) => (j === chosen.index ? { ...s, params: { ...s.params, [paramName]: values[i] } } : s))
        const started = performance.now()
        try {
          const res = await processImage(file, pipeline, accessToken)
          setCells((prev) =>
            prev.map((c, j) =>
              j === i ? { ...c, status: 'done', src: `data:${res.mime};base64,${res.image_base64}`, ms: performance.now() - started } : c,
            ),
          )
        } catch (error) {
          setCells((prev) => prev.map((c, j) => (j === i ? { ...c, status: 'error', error: error instanceof Error ? error.message : 'Failed' } : c)))
        }
      }
    }
    await Promise.all([worker(), worker()])
    setRunning(false)
  }

  return (
    <details className="tool-panel">
      <summary className="tool-panel__summary">
        <SlidersHorizontal size={16} aria-hidden /> {t('Parameter sweep')}
      </summary>
      <div className="tool-panel__body">
        {candidates.length === 0 ? (
          <p className="panel-hint">{t('Add a step with a numeric parameter (e.g. Gaussian blur ksize) to sweep it.')}</p>
        ) : (
          <>
            <div className="form-grid form-grid--sweep">
              <label className="form-grid__full">
                <span>{t('Step')}</span>
                <select value={chosen?.step.key ?? ''} onChange={(e) => choose(e.target.value)} disabled={running}>
                  {candidates.map((c) => (
                    <option key={c.step.key} value={c.step.key}>
                      {c.index + 1}. {opsById.get(c.step.op)?.label ?? c.step.op}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('Parameter')}</span>
                <select
                  value={paramName}
                  onChange={(e) => {
                    setParam(e.target.value)
                    seedRange(chosen?.params?.[e.target.value])
                  }}
                  disabled={running}
                >
                  {chosen?.numeric.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('From')}</span>
                <input type="number" value={from} step="any" onChange={(e) => setFrom(Number(e.target.value))} disabled={running} />
              </label>
              <label>
                <span>{t('To')}</span>
                <input type="number" value={to} step="any" onChange={(e) => setTo(Number(e.target.value))} disabled={running} />
              </label>
              <label>
                <span>{t('Values')}</span>
                <input type="number" min={2} max={MAX_SWEEP_VALUES} value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={running} />
              </label>
            </div>
            <div className="toolbar">
              <button type="button" className="btn btn--primary btn--sm" disabled={disabled || running || !file} onClick={() => void run()}>
                {running ? t('Sweeping…') : t('Run sweep')}
              </button>
              {running && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => (cancelRef.current = true)}>
                  <Square size={14} aria-hidden /> {t('Stop')}
                </button>
              )}
              {!file && <span className="panel-hint">{t('Load a source image first.')}</span>}
            </div>
          </>
        )}
        {cells.length > 0 && chosen && (
          <ul className="sweep-grid" aria-live="polite">
            {cells.map((cell) => (
              <li key={cell.value} className={`sweep-grid__cell sweep-grid__cell--${cell.status}`}>
                {cell.src ? <img src={cell.src} alt={`${paramName} = ${cell.value}`} /> : <div className="sweep-grid__placeholder">{cell.error ?? t(cell.status === 'running' ? 'Running…' : 'Queued')}</div>}
                <div className="sweep-grid__meta">
                  <code>{paramName} = {cell.value}</code>
                  {cell.ms !== undefined && <span>{cell.ms.toFixed(0)} ms</span>}
                </div>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={cell.status !== 'done'}
                  onClick={() => onApply(chosen.step.key, JSON.stringify({ ...(chosen.params ?? {}), [paramName]: cell.value }, null, 2))}
                >
                  {t('Use this value')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
