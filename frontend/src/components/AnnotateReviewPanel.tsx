import { useMemo, useState } from 'react'
import { ClipboardCheck, Search, Wand2 } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { reviewProject, searchAnnotations, type ReviewIssue } from '../lib/annotationReview'
import type { VideoAnnotationProject } from '../types/annotate'

interface AnnotateReviewPanelProps {
  project: VideoAnnotationProject
  onJump: (frameArrayIndex: number, boxId?: string) => void
  onInterpolate: (reidId: string) => void
  onInterpolateAll: () => void
}

const KIND_LABEL: Record<ReviewIssue['kind'], string> = {
  'empty-frame': 'Empty frames',
  'tiny-box': 'Tiny boxes',
  'low-confidence': 'Low-confidence boxes',
  'track-gap': 'Track gaps',
}

/** Dataset health check, keyframe interpolation, and caption search for one project. */
export function AnnotateReviewPanel({ project, onJump, onInterpolate, onInterpolateAll }: AnnotateReviewPanelProps) {
  const { t } = useI18n()
  const review = useMemo(() => reviewProject(project), [project])
  const [query, setQuery] = useState('')
  const hits = useMemo(() => searchAnnotations(project, query), [project, query])
  const maxCount = Math.max(1, ...review.classCounts.map((c) => c.boxes + c.masks))
  const grouped = useMemo(() => {
    const map = new Map<ReviewIssue['kind'], ReviewIssue[]>()
    for (const issue of review.issues) map.set(issue.kind, [...(map.get(issue.kind) ?? []), issue])
    return map
  }, [review])

  return (
    <div className="annotate-review">
      <details className="tool-panel" open>
        <summary className="tool-panel__summary">
          <Search size={16} aria-hidden /> {t('Search captions & identities')}
        </summary>
        <div className="tool-panel__body">
          <label className="gallery-page__search">
            <Search size={14} aria-hidden />
            <span className="visually-hidden">{t('Search annotations')}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('e.g. person in red jacket')}
            />
          </label>
          {query.trim() && (
            hits.length === 0 ? (
              <p className="panel-hint">{t('No matches in captions, tags, or identity names.')}</p>
            ) : (
              <ul className="review-list" aria-live="polite">
                {hits.map((hit, i) => (
                  <li key={`${hit.kind}-${hit.frameArrayIndex}-${hit.boxId ?? i}`}>
                    <button type="button" className="review-list__btn" onClick={() => onJump(hit.frameArrayIndex, hit.boxId)}>
                      <span className="chip">{t(hit.kind)}</span>
                      <strong>{hit.label}</strong>
                      <span>{hit.snippet}</span>
                      <em>{t('Frame {n}', { n: hit.frameArrayIndex + 1 })}</em>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
          <p className="panel-hint panel-hint--tight">{t('Keyword search over what annotators wrote — captions, tags, and names.')}</p>
        </div>
      </details>

      <details className="tool-panel">
        <summary className="tool-panel__summary">
          <ClipboardCheck size={16} aria-hidden /> {t('Review')}
          {review.issues.length > 0 && <span className="chip chip--warn">{review.issues.length}</span>}
        </summary>
        <div className="tool-panel__body">
          <p className="panel-hint panel-hint--tight">
            {t('{a} of {b} frames labelled', { a: review.framesAnnotated, b: project.frames.length })}
          </p>
          {review.classCounts.length > 0 && (
            <ul className="class-bars" aria-label={t('Class balance')}>
              {review.classCounts.map((c) => (
                <li key={c.className}>
                  <span>{c.className}</span>
                  <span className="class-bars__bar" aria-hidden>
                    <span style={{ width: `${((c.boxes + c.masks) / maxCount) * 100}%` }} />
                  </span>
                  <span>{c.boxes}{c.masks > 0 ? ` + ${c.masks}` : ''}</span>
                </li>
              ))}
            </ul>
          )}

          {review.gappyTracks.length > 0 && (
            <div className="review-gaps">
              <div className="toolbar">
                <strong>{t('Tracks with gaps')}</strong>
                <button type="button" className="btn btn--sm" onClick={onInterpolateAll}>
                  <Wand2 size={14} aria-hidden /> {t('Interpolate all')}
                </button>
              </div>
              <ul className="review-list">
                {review.gappyTracks.slice(0, 12).map((g) => (
                  <li key={g.reidId}>
                    <span className="review-list__row">
                      <strong>{project.identities[g.reidId]?.displayName ?? g.reidId}</strong>
                      <span>{t('{n} missing between frames {a}–{b}', { n: g.missing, a: g.first + 1, b: g.last + 1 })}</span>
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onInterpolate(g.reidId)}>
                        {t('Interpolate')}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {[...grouped.entries()]
            .filter(([kind]) => kind !== 'track-gap')
            .map(([kind, issues]) => (
              <details key={kind} className="review-group">
                <summary>
                  {t(KIND_LABEL[kind])} <span className="chip">{issues.length}</span>
                </summary>
                <ul className="review-list">
                  {issues.slice(0, 50).map((issue, i) => (
                    <li key={`${issue.frameArrayIndex}-${issue.boxId ?? i}`}>
                      <button type="button" className="review-list__btn" onClick={() => onJump(issue.frameArrayIndex, issue.boxId)}>
                        <em>{t('Frame {n}', { n: issue.frameArrayIndex + 1 })}</em>
                        <span>{issue.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          {review.issues.length === 0 && <p className="panel-hint">{t('No issues found.')}</p>}
        </div>
      </details>
    </div>
  )
}
