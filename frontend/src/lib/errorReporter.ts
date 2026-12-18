/**
 * Forward uncaught browser errors to the backend log stream (``/api/telemetry/client-error``).
 * No third-party SDK: reports land next to the request logs in the Vercel dashboard.
 * Only the message, stack, and page path are sent — never form contents or tokens.
 */

const MAX_REPORTS_PER_SESSION = 10
let sent = 0
const seen = new Set<string>()

function endpoint(): string {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
  return `${base}/api/telemetry/client-error`
}

export function reportClientError(kind: string, message: string, stack?: string): void {
  if (sent >= MAX_REPORTS_PER_SESSION) return
  const fingerprint = `${kind}:${message}`.slice(0, 300)
  if (seen.has(fingerprint)) return
  seen.add(fingerprint)
  sent++
  const body = JSON.stringify({
    kind: kind.slice(0, 40),
    message: message.slice(0, 2000),
    stack: stack?.slice(0, 8000),
    // Path only: query strings can carry share tokens or auth callback codes.
    url: window.location.pathname.slice(0, 500),
    user_agent: navigator.userAgent.slice(0, 300),
    release: (import.meta.env.VITE_RELEASE as string | undefined)?.slice(0, 80),
  })
  try {
    const blob = new Blob([body], { type: 'application/json' })
    if (navigator.sendBeacon?.(endpoint(), blob)) return
  } catch {
    // fall through to fetch
  }
  void fetch(endpoint(), { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {})
}

export function installErrorReporter(): void {
  if (import.meta.env.DEV || import.meta.env.VITE_DISABLE_ERROR_REPORTS === '1') return
  window.addEventListener('error', (event) => {
    reportClientError('error', event.message || 'Unknown error', event.error instanceof Error ? event.error.stack : undefined)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    if (reason instanceof DOMException && reason.name === 'AbortError') return
    reportClientError(
      'unhandledrejection',
      reason instanceof Error ? reason.message : String(reason),
      reason instanceof Error ? reason.stack : undefined,
    )
  })
}
