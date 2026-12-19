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
  // Phones get the static illustration: the 3D chunk is ~250 kB gzipped.
  if (window.matchMedia?.('(max-width: 48rem)').matches) return false
  return true
}

/** True once the page is idle and the device can afford the 3D scene. */
export function useDeferredScene(timeoutMs = 2500): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!sceneAllowed()) return
    let cancel = () => {}
    const schedule = () => {
      const go = () => setReady(true)
      if ('requestIdleCallback' in window) {
        const id = window.requestIdleCallback(go, { timeout: timeoutMs })
        cancel = () => window.cancelIdleCallback(id)
        return
      }
      // Safari has no requestIdleCallback (TS narrows window to never here).
      const id = globalThis.setTimeout(go, 600)
      cancel = () => globalThis.clearTimeout(id)
    }
    // Loading three.js while the opening intro plays makes the intro stutter: wait until it has gone.
    if (document.querySelector('.intro')) {
      const onDone = () => schedule()
      window.addEventListener(INTRO_DONE_EVENT, onDone, { once: true })
      return () => {
        window.removeEventListener(INTRO_DONE_EVENT, onDone)
        cancel()
      }
    }
    schedule()
    return () => cancel()
  }, [timeoutMs])
  return ready
}
