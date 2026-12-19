import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { useI18n } from '../i18n/context'
import { BrandLogo } from './BrandLogo'
import { INTRO_DONE_EVENT } from '../lib/deferredScene'

const SEEN_KEY = 'vrush-intro-seen'
const HOLD_MS = 1800
const EXIT_MS = 420

/** Plays the intro once per browser session; `?intro=1` replays it. */
function shouldPlay(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (new URLSearchParams(window.location.search).get('intro') === '1') return true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    return window.sessionStorage.getItem(SEEN_KEY) !== '1'
  } catch {
    return false
  }
}

const SPARK_COUNT = 16
const SPARKS = Array.from({ length: SPARK_COUNT }, (_, i) => {
  const angle = (i / SPARK_COUNT) * 360 + (i % 3) * 6
  const dist = 130 + ((i * 37) % 90)
  const hue = ['#2ee6b0', '#2fa8ff', '#8b5cf6', '#ff4fa3'][i % 4]
  const delay = 0.66 + (i % 5) * 0.02
  const size = 3 + (i % 3)
  return { angle, dist, hue, delay, size }
})

const TITLE = 'V-Rush'

export function IntroSplash() {
  const { t } = useI18n()
  const [phase, setPhase] = useState<'play' | 'exit' | 'done'>(() => (shouldPlay() ? 'play' : 'done'))

  const finish = useCallback(() => {
    setPhase((p) => (p === 'play' ? 'exit' : p))
  }, [])

  useEffect(() => {
    if (phase === 'done') return
    try {
      window.sessionStorage.setItem(SEEN_KEY, '1')
    } catch {
      /* storage unavailable — intro simply replays */
    }
    if (phase === 'play') {
      const id = window.setTimeout(finish, HOLD_MS)
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish()
      }
      window.addEventListener('keydown', onKey)
      return () => {
        window.clearTimeout(id)
        window.removeEventListener('keydown', onKey)
      }
    }
    const id = window.setTimeout(() => {
      setPhase('done')
      window.dispatchEvent(new Event(INTRO_DONE_EVENT))
    }, EXIT_MS)
    return () => window.clearTimeout(id)
  }, [phase, finish])

  if (phase === 'done') return null

  return (
    <div className={`intro${phase === 'exit' ? ' intro--exit' : ''}`} onClick={finish} role="presentation">
      <div className="intro__aurora" aria-hidden />
      <div className="intro__grid" aria-hidden />

      <div className="intro__stage" aria-hidden>
        <span className="intro__ring intro__ring--1" />
        <span className="intro__ring intro__ring--2" />
        <span className="intro__ring intro__ring--3" />
        <span className="intro__halo" />
        {SPARKS.map((s, i) => (
          <span
            key={i}
            className="intro__spark"
            style={
              {
                '--a': `${s.angle}deg`,
                '--d': `${s.dist}px`,
                '--c': s.hue,
                '--delay': `${s.delay}s`,
                '--s': `${s.size}px`,
              } as CSSProperties
            }
          />
        ))}
        <BrandLogo size={148} className="intro__logo brand-logo--animated" />
      </div>

      <h1 className="intro__title" aria-label={TITLE}>
        {TITLE.split('').map((ch, i) => (
          <span key={i} style={{ animationDelay: `${0.72 + i * 0.042}s` }} aria-hidden>
            {ch}
          </span>
        ))}
      </h1>
      <p className="intro__tagline">{t('See every pixel. Build vision at rush speed.')}</p>
      <span className="intro__bar" aria-hidden>
        <span />
      </span>

      <button
        type="button"
        className="intro__skip"
        onClick={(e) => {
          e.stopPropagation()
          finish()
        }}
      >
        {t('Skip')}
      </button>
    </div>
  )
}
