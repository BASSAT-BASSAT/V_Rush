import { useI18n } from '../i18n/context'
import type { AnnotatedFrame, AnnotationBox, ReIdIdentity } from '../types/annotate'

interface BoxInspectorProps {
  frame: AnnotatedFrame
  identities: ReIdIdentity[]
  selectedBoxId: string | null
  onSelect: (boxId: string | null) => void
  onChange: (boxId: string, patch: Partial<Pick<AnnotationBox, 'bbox' | 'className' | 'reidId'>>) => void
  onDelete: (boxId: string) => void
}

const COORDS = ['x1', 'y1', 'x2', 'y2'] as const

/**
 * Structured, keyboard-only alternative to the canvas: every box on the frame as a row
 * with editable coordinates, class, and identity (WCAG 2.2 — no pointer-only paths).
 */
export function BoxInspector({ frame, identities, selectedBoxId, onSelect, onChange, onDelete }: BoxInspectorProps) {
  const { t } = useI18n()

  const setCoord = (box: AnnotationBox, index: number, raw: string) => {
    const value = Number(raw)
    if (!Number.isFinite(value)) return
    const bbox = [...box.bbox] as AnnotationBox['bbox']
    const limit = index % 2 === 0 ? frame.width : frame.height
    bbox[index] = Math.max(0, Math.min(limit, value))
    // Keep x1 < x2 and y1 < y2 with at least one pixel.
    if (bbox[2] <= bbox[0]) bbox[index === 0 ? 0 : 2] = index === 0 ? bbox[2] - 1 : bbox[0] + 1
    if (bbox[3] <= bbox[1]) bbox[index === 1 ? 1 : 3] = index === 1 ? bbox[3] - 1 : bbox[1] + 1
    onChange(box.id, { bbox })
  }

  return (
    <details className="tool-panel box-inspector">
      <summary className="tool-panel__summary">
        {t('Boxes on this frame')} <span className="chip">{frame.boxes.length}</span>
      </summary>
      <div className="tool-panel__body">
        {frame.boxes.length === 0 ? (
          <p className="panel-hint">{t('No boxes on this frame yet.')}</p>
        ) : (
          <table className="data-table box-inspector__table">
            <caption className="visually-hidden">{t('Boxes on this frame')}</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">{t('Class')}</th>
                <th scope="col">{t('Identity')}</th>
                {COORDS.map((c) => (
                  <th key={c} scope="col">{c}</th>
                ))}
                <th scope="col"><span className="visually-hidden">{t('Actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {frame.boxes.map((box, i) => (
                <tr key={box.id} className={box.id === selectedBoxId ? 'is-selected' : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-pressed={box.id === selectedBoxId}
                      title={t('Select')}
                      onClick={() => onSelect(box.id === selectedBoxId ? null : box.id)}
                    >
                      {i + 1}
                    </button>
                    {box.source === 'interpolated' && <span className="chip" title={t('Interpolated — check it')}>~</span>}
                  </th>
                  <td>
                    <input
                      aria-label={t('Class of box {n}', { n: i + 1 })}
                      value={box.className}
                      onChange={(e) => onChange(box.id, { className: e.target.value.toLowerCase() })}
                      size={8}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={t('Identity of box {n}', { n: i + 1 })}
                      value={box.reidId}
                      onChange={(e) => onChange(box.id, { reidId: e.target.value })}
                    >
                      {identities.map((ident) => (
                        <option key={ident.id} value={ident.id}>{ident.displayName}</option>
                      ))}
                      {!identities.some((ident) => ident.id === box.reidId) && <option value={box.reidId}>{box.reidId}</option>}
                    </select>
                  </td>
                  {COORDS.map((c, ci) => (
                    <td key={c}>
                      <input
                        type="number"
                        inputMode="numeric"
                        aria-label={t('{coord} of box {n}', { coord: c, n: i + 1 })}
                        value={Math.round(box.bbox[ci])}
                        min={0}
                        max={ci % 2 === 0 ? frame.width : frame.height}
                        onChange={(e) => setCoord(box, ci, e.target.value)}
                      />
                    </td>
                  ))}
                  <td>
                    <button type="button" className="icon-btn icon-btn--danger" onClick={() => onDelete(box.id)} aria-label={t('Delete box {n}', { n: i + 1 })}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </details>
  )
}
