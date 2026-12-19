import { useI18n } from '../i18n/context'
import type { OpInfo, ProcessResponse } from '../types/cv'

interface StageStripProps {
  beforeUrl: string | null
  diagnostics: NonNullable<ProcessResponse['step_diagnostics']>
  opsById: Map<string, OpInfo>
  /** True when the pipeline changed after this run; thumbnails describe the old stack. */
  stale: boolean
  /** Stage currently shown at full resolution in the After pane (null = full pipeline). */
  inspecting: number | null
  busy: boolean
  onInspect: (stepIndex: number | null) => void
}

/**
 * Filmstrip of every intermediate result. Thumbnails come from the same server run;
 * clicking one re-runs the pipeline up to that step at full resolution.
 */
export function StageStrip({ beforeUrl, diagnostics, opsById, stale, inspecting, busy, onInspect }: StageStripProps) {
  const { t } = useI18n()
  const withThumbs = diagnostics.filter((d) => d.thumbnail_base64)
  if (withThumbs.length === 0) return null

  return (
    <section className="stage-strip" aria-label={t('Intermediate results')}>
      <div className="stage-strip__head">
        <h3>{t('Intermediate results')}</h3>
        {stale && <span className="chip chip--warn">{t('Pipeline changed — run again to refresh')}</span>}
        {inspecting !== null && (
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => onInspect(null)}>
            {t('Show full pipeline')}
          </button>
        )}
      </div>
      <ol className="stage-strip__list">
        {beforeUrl && (
          <li className="stage-strip__item">
            <figure>
              <img src={beforeUrl} alt={t('Input')} loading="lazy" />
              <figcaption>
                <span className="stage-strip__idx">0</span> {t('Input')}
              </figcaption>
            </figure>
          </li>
        )}
        {diagnostics.map((d) => {
          const label = opsById.get(d.op)?.label ?? d.op
          const active = inspecting === d.index
          return (
            <li key={`${d.index}-${d.op}`} className={`stage-strip__item${active ? ' stage-strip__item--on' : ''}`}>
              <button
                type="button"
                className="stage-strip__btn"
                disabled={busy || stale}
                aria-pressed={active}
                title={t('Inspect step {n} at full resolution', { n: d.index + 1 })}
                onClick={() => onInspect(d.index)}
              >
                <figure>
                  {d.thumbnail_base64 ? (
                    <img src={`data:image/jpeg;base64,${d.thumbnail_base64}`} alt={label} loading="lazy" />
                  ) : (
                    <span className="stage-strip__missing" />
                  )}
                  <figcaption>
                    <span className="stage-strip__idx">{d.index + 1}</span> {label}
                    <span className="stage-strip__ms">{d.elapsed_ms.toFixed(1)} ms</span>
                  </figcaption>
                </figure>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
