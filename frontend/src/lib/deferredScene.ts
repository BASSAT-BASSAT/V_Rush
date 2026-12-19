import { useEffect, useState } from 'react'

/** Fired by the opening intro once it has fully left the screen. */
export const INTRO_DONE_EVENT = 'vrush:intro-done'

/** Should the heavy WebGL scene load at all on this device? */
export function sceneAllowed(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  if (nav.connection?.saveData) return false
  if (/(^|-)2g$/.test(nav.connection?.effectiveType ?? '')) return false
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  if (window.matchMedia?.('(max-width: 48rem)').matches) return false
  return true
}

/** True once the page can mount the landing WebGL scene (after intro when applicable). */
export function useDeferredScene(introWaitMs = 3200): boolean {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!sceneAllowed()) return

    let cancelled = false
    const go = () => {
      if (!cancelled) setReady(true)
    }

    let introTimer: ReturnType<typeof setTimeout> | undefined
    let startTimer: ReturnType<typeof setTimeout> | undefined

    const arm = () => {
      // requestIdleCallback can stall in background tabs and embedded previews; use a short timer.
      startTimer = globalThis.setTimeout(go, 280)
    }

    if (document.querySelector('.intro')) {
      const onDone = () => arm()
      window.addEventListener(INTRO_DONE_EVENT, onDone, { once: true })
      introTimer = globalThis.setTimeout(arm, introWaitMs)
      return () => {
        cancelled = true
        window.removeEventListener(INTRO_DONE_EVENT, onDone)
        if (introTimer !== undefined) globalThis.clearTimeout(introTimer)
        if (startTimer !== undefined) globalThis.clearTimeout(startTimer)
      }
    }

    arm()
    return () => {
      cancelled = true
      if (startTimer !== undefined) globalThis.clearTimeout(startTimer)
    }
  }, [introWaitMs])

  return ready
}