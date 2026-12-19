import { MessageCircle } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useI18n } from '../i18n/context'
import { BUBBLE, savedBubblePosition } from '../lib/chatPlacement'

const loadChat = () => import('./AssistantChat')
const AssistantChat = lazy(loadChat)

function mayPrefetchHeavyBundles(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  if (nav.connection?.saveData) return false
  if (/(^|-)2g$/.test(nav.connection?.effectiveType ?? '')) return false
  return true
}

/**
 * The Botpress webchat bundle is ~1 MB. Show a look-alike bubble instead and only download the real
 * chat when someone shows intent (hover/focus prefetches, click loads and opens it).
 */
export function ChatLauncher() {
  const { t } = useI18n()
  const [wanted, setWanted] = useState(false)
  const [pos, setPos] = useState(() => savedBubblePosition())

  useEffect(() => {
    if (wanted) return
    const onResize = () => setPos(savedBubblePosition())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [wanted])

  if (!import.meta.env.VITE_BOTPRESS_CLIENT_ID) return null

  const placeholder = (loading: boolean) => (
    <button
      type="button"
      className={`chat-launcher${loading ? ' chat-launcher--loading' : ''}`}
      style={{ left: pos.x, top: pos.y, width: BUBBLE, height: BUBBLE }}
      aria-label={t('Open V-Rush helper')}
      aria-busy={loading}
      onPointerEnter={() => {
        if (mayPrefetchHeavyBundles()) void loadChat()
      }}
      onFocus={() => {
        if (mayPrefetchHeavyBundles()) void loadChat()
      }}
      onClick={() => setWanted(true)}
    >
      <MessageCircle size={24} aria-hidden />
    </button>
  )

  if (!wanted) return placeholder(false)
  return (
    <Suspense fallback={placeholder(true)}>
      <AssistantChat initialOpen />
    </Suspense>
  )
}
