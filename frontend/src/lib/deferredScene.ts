import { useEffect, useState } from 'react'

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
    const go = () => setReady(true)
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(go, { timeout: timeoutMs })
      return () => window.cancelIdleCallback(id)
    }
    // Safari has no requestIdleCallback (TS narrows window to never here).
    const id = globalThis.setTimeout(go, 600)
    return () => globalThis.clearTimeout(id)
  }, [timeoutMs])
  return ready
}
