import type { CSSProperties } from 'react'
import { ExternalLink } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { kernelForOp, opencvDocUrl } from '../lib/kernels'
import type { OpInfo } from '../types/cv'

interface OpExplainProps {
  op: string
  meta: OpInfo | undefined
  paramsJson: string
}

function parse(json: string): Record<string, unknown> {
  try {
    const v = JSON.parse(json || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function cellStyle(value: number, maxAbs: number): CSSProperties {
  const t = maxAbs === 0 ? 0 : value / maxAbs
  const alpha = Math.min(1, Math.abs(t))
  return {
    background: t >= 0 ? `rgb(56 189 248 / ${alpha * 0.85})` : `rgb(251 146 60 / ${alpha * 0.85})`,
  }
}

/** Side explanation for one step: what it does, its kernel for the current params, and the OpenCV docs. */
export function OpExplain({ op, meta, paramsJson }: OpExplainProps) {
  const { t } = useI18n()
  const params = parse(paramsJson)
  const kernel = kernelForOp(op, params)
  const doc = opencvDocUrl(op)
  const detail = meta?.detail_doc?.trim() || meta?.description?.trim() || ''
  const maxAbs = kernel ? Math.max(...kernel.matrix.flat().map(Math.abs)) : 0
  const big = kernel ? kernel.matrix.length > 7 : false

  return (
    <div className="op-explain" role="region" aria-label={t('How this step works')}>
      {detail && <p className="op-explain__detail">{detail}</p>}
      {kernel && (
        <figure className="op-explain__kernel">
          <figcaption>
            <strong>{kernel.title}</strong> — {kernel.note}
          </figcaption>
          <table
            className={`kernel-grid${big ? ' kernel-grid--dense' : ''}`}
            aria-label={kernel.title}
          >
            <tbody>
              {kernel.matrix.map((row, i) => (
                <tr key={i}>
                  {row.map((v, j) => (
                    <td key={j} style={cellStyle(v, maxAbs)} title={v.toFixed(5)}>
                      {big ? '' : Math.abs(v) < 1 && v !== 0 ? v.toFixed(3) : String(Number(v.toFixed(2)))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      )}
      {doc && (
        <a className="op-explain__link" href={doc} target="_blank" rel="noreferrer noopener">
          {t('OpenCV documentation')} <ExternalLink size={12} aria-hidden />
        </a>
      )}
    </div>
  )
}
