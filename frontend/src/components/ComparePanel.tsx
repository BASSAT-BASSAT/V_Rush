import { useEffect, useState } from 'react'
import { GitCompareArrows, Pin, RotateCcw, X } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { dataUrlToBlob, diffInWorker, rgbaToDataUrl } from '../lib/pixelClient'
import type { RecipeStep } from '../lib/recipeStorage'
import type { ImageStats, ProcessResponse } from '../types/cv'

export interface CompareSnapshot {
  label: string
  steps: RecipeStep[]
  imageSrc: string
  stats: ImageStats | null
  totalMs: number
  width: number
  height: number
}

interface ComparePanelProps {
  /** Current (B) run, or null before any run. */
  current: { steps: RecipeStep[]; imageSrc: string; result: ProcessResponse } | null
  onRestore: (steps: RecipeStep[]) => void
}

function totalMs(result: ProcessResponse): number {
  return (result.step_diagnostics ?? []).reduce((sum, d) => sum + d.elapsed_ms, 0)
}

function fmt(values: [number, number, number] | undefined): string {
  return values ? values.map((v) => v.toFixed(1)).join(' / ') : '—'
}

function summarize(steps: RecipeStep[]): string {
  return steps.map((s) => s.op).join(' → ') || '∅'
}

/** Pin one run as A, change the pipeline, run again as B, and compare pixels and timing. */
export function ComparePanel({ current, onRestore }: ComparePanelProps) {
  const { t } = useI18n()
  const [pinned, setPinned] = useState<CompareSnapshot | null>(null)
  const [gain, setGain] = useState(4)
  /** Diff result tagged with the inputs it was computed from; stale results are ignored. */
  const [computed, setComputed] = useState<{
    a: string
    b: string
    gain: number
    url?: string
    mad?: number
    psnr?: number
    changed?: number
    error?: string
  } | null>(null)

  const sameAsPinned = Boolean(pinned && current && pinned.imageSrc === current.imageSrc)
  const fresh =
    computed && pinned && current && computed.a === pinned.imageSrc && computed.b === current.imageSrc && computed.gain === gain
      ? computed
      : null
  const diff = fresh?.url ? { url: fresh.url, mad: fresh.mad ?? 0, psnr: fresh.psnr ?? 0, changed: fresh.changed ?? 0 } : null
  const diffError = fresh?.error ?? null

  // Keyed on the image strings, not the ``current`` object, so re-renders never re-trigger the diff.
  const pinnedSrc = pinned?.imageSrc ?? null
  const currentSrc = current?.imageSrc ?? null
  useEffect(() => {
    if (!pinnedSrc || !currentSrc || pinnedSrc === currentSrc) return
    let cancelled = false
    const a = pinnedSrc
    const b = currentSrc
    diffInWorker(dataUrlToBlob(a), dataUrlToBlob(b), 900, gain)
      .then((d) => {
        if (!cancelled) {
          setComputed({ a, b, gain, url: rgbaToDataUrl(d.heatmap, d.width, d.height), mad: d.meanAbsDiff, psnr: d.psnr, changed: d.changedFraction })
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setComputed({ a, b, gain, error: e instanceof Error ? e.message : 'Compare failed' })
      })
    return () => {
      cancelled = true
    }
  }, [pinnedSrc, currentSrc, gain])

  const pin = () => {
    if (!current) return
    setPinned({
      label: 'A',
      steps: current.steps,
      imageSrc: current.imageSrc,
      stats: current.result.after_stats ?? null,
      totalMs: totalMs(current.result),
      width: current.result.width,
      height: current.result.height,
    })
  }

  return (
    <details className="tool-panel">
      <summary className="tool-panel__summary">
        <GitCompareArrows size={16} aria-hidden /> {t('A/B compare')}
        {pinned && <span className="chip">{t('A pinned')}</span>}
      </summary>
      <div className="tool-panel__body">
        <p className="panel-hint panel-hint--tight">
          {t('Pin a run as A, change parameters or steps, run again — B is always the latest run.')}
        </p>
        <div className="toolbar">
          <button type="button" className="btn btn--sm" disabled={!current} onClick={pin}>
            <Pin size={14} aria-hidden /> {pinned ? t('Re-pin current as A') : t('Pin current as A')}
          </button>
          {pinned && (
            <>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => onRestore(pinned.steps)}>
                <RotateCcw size={14} aria-hidden /> {t("Restore A's pipeline")}
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPinned(null)}>
                <X size={14} aria-hidden /> {t('Unpin')}
              </button>
            </>
          )}
        </div>

        {pinned && current && (
          <>
            <div className="compare-grid">
              <figure>
                <img src={pinned.imageSrc} alt={t('Variant A output')} />
                <figcaption>A · <code>{summarize(pinned.steps)}</code></figcaption>
              </figure>
              <figure>
                <img src={current.imageSrc} alt={t('Variant B output')} />
                <figcaption>B · <code>{summarize(current.steps)}</code></figcaption>
              </figure>
              <figure>
                {sameAsPinned ? (
                  <p className="panel-hint">{t('B is identical to A. Change something and run again.')}</p>
                ) : diff ? (
                  <img src={diff.url} alt={t('Difference heatmap')} />
                ) : (
                  <p className="panel-hint">{diffError ?? t('Computing difference…')}</p>
                )}
                <figcaption>
                  |A − B|
                  <label className="compare-grid__gain">
                    {t('gain')}
                    <input type="range" min={1} max={16} value={gain} onChange={(e) => setGain(Number(e.target.value))} />
                    ×{gain}
                  </label>
                </figcaption>
              </figure>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t('Metric')}</th>
                  <th scope="col">A</th>
                  <th scope="col">B</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t('Size')}</th>
                  <td>{pinned.width}×{pinned.height}</td>
                  <td>{current.result.width}×{current.result.height}</td>
                </tr>
                <tr>
                  <th scope="row">{t('Mean R/G/B')}</th>
                  <td>{fmt(pinned.stats?.mean)}</td>
                  <td>{fmt(current.result.after_stats?.mean)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('Std R/G/B')}</th>
                  <td>{fmt(pinned.stats?.std)}</td>
                  <td>{fmt(current.result.after_stats?.std)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('Server time')}</th>
                  <td>{pinned.totalMs.toFixed(1)} ms</td>
                  <td>{totalMs(current.result).toFixed(1)} ms</td>
                </tr>
              </tbody>
            </table>
            {diff && (
              <dl className="metric-row">
                <div><dt>{t('Mean abs. diff')}</dt><dd>{diff.mad.toFixed(2)}</dd></div>
                <div><dt>PSNR</dt><dd>{Number.isFinite(diff.psnr) ? `${diff.psnr.toFixed(2)} dB` : '∞'}</dd></div>
                <div><dt>{t('Pixels changed')}</dt><dd>{(diff.changed * 100).toFixed(1)}%</dd></div>
              </dl>
            )}
          </>
        )}
      </div>
    </details>
  )
}
