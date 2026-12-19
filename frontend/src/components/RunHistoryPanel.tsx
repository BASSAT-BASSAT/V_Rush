import { Download, History, RotateCcw, Trash2 } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { downloadJson, runHistoryReport, type RunHistoryEntry } from '../lib/runHistory'
import type { RecipeStep } from '../lib/recipeStorage'

interface RunHistoryPanelProps {
  entries: RunHistoryEntry[]
  onRestore: (steps: RecipeStep[]) => void
  onRemove: (id: string) => void
  onClear: () => void
}

function when(iso: string, locale: string): string {
  try {
    return new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return iso
  }
}

/** Every successful run, kept locally with its recipe, input hash, and timing. */
export function RunHistoryPanel({ entries, onRestore, onRemove, onClear }: RunHistoryPanelProps) {
  const { t, lang } = useI18n()
  return (
    <details className="tool-panel">
      <summary className="tool-panel__summary">
        <History size={16} aria-hidden /> {t('Run history')}
        <span className="chip">{entries.length}</span>
      </summary>
      <div className="tool-panel__body">
        {entries.length === 0 ? (
          <p className="panel-hint">{t('Runs you make appear here with their recipe, input hash, and timing.')}</p>
        ) : (
          <>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => downloadJson(runHistoryReport(entries), 'vrush-run-history.json')}
              >
                <Download size={14} aria-hidden /> {t('Export report')}
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onClear}>
                <Trash2 size={14} aria-hidden /> {t('Clear history')}
              </button>
            </div>
            <ol className="run-history">
              {entries.map((entry) => (
                <li key={entry.id} className="run-history__item">
                  {entry.thumbnail ? <img src={entry.thumbnail} alt="" /> : <span className="run-history__thumb" />}
                  <div className="run-history__text">
                    <strong title={entry.input.sha256}>{entry.input.name}</strong>
                    <span>
                      {when(entry.at, lang)} · {entry.steps.length} {t('steps')} · {entry.totalMs.toFixed(0)} ms
                      {entry.cached ? ` · ${t('cached')}` : ''}
                      {entry.detections > 0 ? ` · ${entry.detections} ${t('detections')}` : ''}
                    </span>
                    <code>{entry.steps.map((s) => s.op).join(' → ')}</code>
                  </div>
                  <div className="run-history__actions">
                    <button type="button" className="icon-btn" title={t('Restore this recipe')} onClick={() => onRestore(entry.steps)}>
                      <RotateCcw size={14} aria-hidden />
                      <span className="visually-hidden">{t('Restore this recipe')}</span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title={t('Download run JSON')}
                      onClick={() => downloadJson({ schema: 'vrush-run-v1', ...entry, thumbnail: undefined }, `run-${entry.id.slice(0, 8)}.json`)}
                    >
                      <Download size={14} aria-hidden />
                      <span className="visually-hidden">{t('Download run JSON')}</span>
                    </button>
                    <button type="button" className="icon-btn icon-btn--danger" title={t('Remove')} onClick={() => onRemove(entry.id)}>
                      ×<span className="visually-hidden">{t('Remove')}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  )
}
