import { useState } from 'react'
import { CheckCircle2, GraduationCap, Sparkles } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { readLessonProgress, STUDIO_EXAMPLES, type LessonCheck, type StudioExample } from '../lib/examples'

interface ExamplesPanelProps {
  mode: 'classical' | 'ml'
  busy: boolean
  activeLessonId: string | null
  lessonCheck: LessonCheck | null
  progress: Record<string, string>
  onLoad: (example: StudioExample, asLesson: boolean) => void
  onExitLesson: () => void
}

/** Ready-made recipes on bundled sample photos, plus guided lessons with automatic checks. */
export function ExamplesPanel({ mode, busy, activeLessonId, lessonCheck, progress, onLoad, onExitLesson }: ExamplesPanelProps) {
  const { t } = useI18n()
  const [showHint, setShowHint] = useState(false)
  const examples = STUDIO_EXAMPLES.filter((e) => !e.lesson && e.mode === mode)
  const lessons = STUDIO_EXAMPLES.filter((e) => e.lesson)
  const active = lessons.find((l) => l.id === activeLessonId) ?? null
  const done = { ...readLessonProgress(), ...progress }

  return (
    <details className="tool-panel" open={Boolean(active)}>
      <summary className="tool-panel__summary">
        <Sparkles size={16} aria-hidden /> {t('Examples & lessons')}
        {active && <span className="chip chip--accent">{t('Lesson {n}', { n: active.lesson!.number })}</span>}
      </summary>
      <div className="tool-panel__body">
        {active?.lesson && (
          <div className={`lesson-card${lessonCheck?.pass ? ' lesson-card--pass' : ''}`} role="region" aria-label={active.title}>
            <h4>
              <GraduationCap size={16} aria-hidden /> {active.title}
            </h4>
            <p><strong>{t('Goal')}:</strong> {active.lesson.goal}</p>
            {showHint ? (
              <p className="lesson-card__hint">{active.lesson.hint}</p>
            ) : (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowHint(true)}>
                {t('Show hint')}
              </button>
            )}
            <p className="lesson-card__check" role="status" aria-live="polite">
              {lessonCheck ? (
                <>
                  {lessonCheck.pass ? <CheckCircle2 size={16} aria-hidden /> : null} {lessonCheck.message}
                </>
              ) : (
                t('Edit the pipeline, then press Run — your result is checked automatically.')
              )}
            </p>
            <div className="toolbar">
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => onLoad(active, false)}>
                {t('Show solution')}
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onExitLesson}>
                {t('Exit lesson')}
              </button>
            </div>
          </div>
        )}

        {examples.length > 0 && (
          <>
            <h4 className="tool-panel__subhead">{t('Examples')}</h4>
            <ul className="example-list">
              {examples.map((ex) => (
                <li key={ex.id}>
                  <button type="button" className="example-list__btn" disabled={busy} onClick={() => onLoad(ex, false)}>
                    <strong>{ex.title}</strong>
                    <span>{ex.summary}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {mode === 'classical' && (
          <>
            <h4 className="tool-panel__subhead">{t('Guided lessons')}</h4>
            <ol className="example-list">
              {lessons.map((ex) => (
                <li key={ex.id}>
                  <button
                    type="button"
                    className={`example-list__btn${ex.id === activeLessonId ? ' example-list__btn--on' : ''}`}
                    disabled={busy}
                    onClick={() => {
                      setShowHint(false)
                      onLoad(ex, true)
                    }}
                  >
                    <strong>
                      {done[ex.id] && <CheckCircle2 size={14} aria-label={t('Completed')} />} {ex.title}
                    </strong>
                    <span>{ex.summary}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  )
}
