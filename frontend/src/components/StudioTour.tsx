import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n/context'

const DONE_KEY = 'vrush-studio-tour-v1'
/** Dispatch this on window to (re)start the tour, e.g. from the Ctrl+K palette. */
export const START_TOUR_EVENT = 'vrush:start-tour'

type Step = { target: string; title: string; body: string }

const STEPS: Step[] = [
  {
    target: '[data-tour="source"]',
    title: '1 · Load an image',
    body: 'Drop a photo here, or open Examples & lessons for a ready-made sample and a guided exercise.',
  },
  {
    target: '[data-tour="ops"]',
    title: '2 · Stack operations',
    body: 'Pick filters, edges, morphology or segmentation from Add ops. Each one becomes a step you can tune in Pipeline.',
  },
  {
    target: '[data-tour="run"]',
    title: '3 · Run the pipeline',
    body: 'Run it (Ctrl+Enter), or switch on Live to re-run as you edit. Every stage gets its own preview.',
  },
  {
    target: '[data-tour="tools"]',
    title: '4 · Compare and explore',
    body: 'Pin a result for A/B compare, sweep a parameter across values, and reopen any earlier run from history.',
  },
]

type Rect = { top: number; left: number; width: number; height: number }
const PAD = 8

function tourDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1'
  } catch {
    return true
  }
}

/** Four-step spotlight tour of Studio. Shows once per browser; replay from the Ctrl+K palette. */
export function StudioTour() {
  const { t } = useI18n()
  const [index, setIndex] = useState<number | null>(null)
  const [rect, setRect] = useState<Rect | null>(null)

  const finish = useCallback(() => {
    setIndex(null)
    try {
      localStorage.setItem(DONE_KEY, '1')
    } catch {
      /* ignore */
    }
  }, [])

  // Auto-start once, after the intro animation (if any) has left the screen.
  useEffect(() => {
    const onStart = () => setIndex(0)
    window.addEventListener(START_TOUR_EVENT, onStart)
    let timer = 0
    if (!tourDone() && !window.matchMedia('(max-width: 48rem)').matches) {
      const tryStart = () => {
        if (document.querySelector('.intro')) timer = window.setTimeout(tryStart, 500)
        else setIndex((i) => i ?? 0)
      }
      timer = window.setTimeout(tryStart, 1200)
    }
    return () => {
      window.removeEventListener(START_TOUR_EVENT, onStart)
      window.clearTimeout(timer)
    }
  }, [])

  const step = index === null ? null : STEPS[index]

  // Track the highlighted element through scrolling and resizing.
  useLayoutEffect(() => {
    if (!step) return
    const el = document.querySelector<HTMLElement>(step.target)
    if (!el) return
    // Only scroll when the target is not already fully visible; tall panels align to the top.
    const r0 = el.getBoundingClientRect()
    if (r0.top < 72 || r0.bottom > window.innerHeight - 16) {
      el.scrollIntoView({ block: r0.height > window.innerHeight * 0.6 ? 'start' : 'center', behavior: 'smooth' })
    }
    let raf = 0
    const measure = () => {
      const r = el.getBoundingClientRect()
      setRect((prev) => {
        const next = { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 }
        return prev &&
          Math.abs(prev.top - next.top) < 0.5 &&
          Math.abs(prev.left - next.left) < 0.5 &&
          Math.abs(prev.width - next.width) < 0.5 &&
          Math.abs(prev.height - next.height) < 0.5
          ? prev
          : next
      })
    }
    // Follow the element every frame while smooth scrolling settles (~1s), then on scroll/resize only.
    const until = performance.now() + 1100
    const follow = () => {
      measure()
      if (performance.now() < until) raf = requestAnimationFrame(follow)
    }
    follow()
    const onChange = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    const ro = new ResizeObserver(onChange)
    // Layout above the target can shift without any scroll/resize event (e.g. a toast closing).
    const poll = window.setInterval(measure, 250)
    ro.observe(el)
    window.addEventListener('resize', onChange)
    window.addEventListener('scroll', onChange, true)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.clearInterval(poll)
      window.removeEventListener('resize', onChange)
      window.removeEventListener('scroll', onChange, true)
    }
  }, [step])

  useEffect(() => {
    if (index === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
      else if (e.key === 'ArrowRight' || e.key === 'Enter')
        setIndex((i) => (i === null ? null : i + 1 < STEPS.length ? i + 1 : (finish(), null)))
      else if (e.key === 'ArrowLeft') setIndex((i) => (i ? i - 1 : i))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, finish])

  if (index === null || !step || !rect) return null

  const last = index === STEPS.length - 1
  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardW = Math.min(340, vw - 32)
  // Prefer the side with more room; fall back to below/above when the target is wide.
  const roomRight = vw - (rect.left + rect.width)
  const roomLeft = rect.left
  let cardLeft: number
  let cardTop: number
  if (roomRight > cardW + 24) {
    cardLeft = rect.left + rect.width + 16
    cardTop = rect.top
  } else if (roomLeft > cardW + 24) {
    cardLeft = rect.left - cardW - 16
    cardTop = rect.top
  } else {
    cardLeft = rect.left + rect.width / 2 - cardW / 2
    cardTop = rect.top + rect.height + 16 > vh - 220 ? rect.top - 216 : rect.top + rect.height + 16
  }
  cardLeft = Math.max(16, Math.min(cardLeft, vw - cardW - 16))
  cardTop = Math.max(16, Math.min(cardTop, vh - 230))

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="tour__shade" onClick={finish} />
      <div
        className="tour__spot"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        aria-hidden
      />
      <div className="tour__card" style={{ top: cardTop, left: cardLeft, width: cardW }} key={index}>
        <div className="tour__dots" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s.target} className={i === index ? 'tour__dot tour__dot--on' : 'tour__dot'} />
          ))}
        </div>
        <h2 id="tour-title" className="tour__title">
          {t(step.title)}
        </h2>
        <p className="tour__body">{t(step.body)}</p>
        <div className="tour__actions">
          <button type="button" className="tour__skip" onClick={finish}>
            {t('Skip tour')}
          </button>
          <div className="tour__nav">
            {index > 0 && (
              <button type="button" className="btn btn--sm" onClick={() => setIndex(index - 1)}>
                {t('Back')}
              </button>
            )}
            <button
              type="button"
              className="btn btn--primary btn--sm"
              autoFocus
              onClick={() => (last ? finish() : setIndex(index + 1))}
            >
              {last ? t('Start building') : t('Next')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
