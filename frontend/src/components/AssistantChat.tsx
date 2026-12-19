import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Fab, Webchat } from '@botpress/webchat'
import { useTheme } from '../hooks/useTheme'
import { chatWindowRect, clampBubble, savedBubblePosition, BUBBLE, BUBBLE_STORAGE_KEY } from '../lib/chatPlacement'

/** Botpress webchat client ID (public; identifies the bot's webchat, grants no account access). */
const CLIENT_ID = import.meta.env.VITE_BOTPRESS_CLIENT_ID as string | undefined
const DRAG_THRESHOLD = 5

/**
 * <Webchat> forwards extra props to its inner <Chat>, whose header X calls `closeWindow`.
 * The prop is missing from Webchat's published types, so it is passed through this cast;
 * without it the X button renders but does nothing.
 */
type CloseWindowProp = { closeWindow?: () => void }

function viewport() {
  return { w: window.innerWidth, h: window.innerHeight }
}

/** Floating V-Rush helper: answers "where is X" and basic computer vision questions. Drag the bubble to move it. */
export default function AssistantChat({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen)
  const [pos, setPos] = useState(() => savedBubblePosition())
  const [vp, setVp] = useState(viewport)
  const bubble = useRef<HTMLDivElement>(null)
  const drag = useRef<{ dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(null)
  const { theme } = useTheme()

  // Keep the bubble on screen when the window is resized.
  useEffect(() => {
    const onResize = () => {
      const next = viewport()
      setVp(next)
      setPos((p) => clampBubble(p, next))
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  if (!CLIENT_ID) return null

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, startX: e.clientX, startY: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return
    d.moved = true
    setPos(clampBubble({ x: e.clientX - d.dx, y: e.clientY - d.dy }, viewport()))
  }

  // Pointer capture retargets the click away from the Fab, so a tap (no drag) toggles here.
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) {
      if (e.type === 'pointerup') setOpen((v) => !v)
      return
    }
    setPos((p) => {
      localStorage.setItem(BUBBLE_STORAGE_KEY, JSON.stringify(p))
      return p
    })
  }

  const win = chatWindowRect(pos, vp)

  const closeChat = () => {
    setOpen(false)
    // Return focus to the bubble so keyboard users are not stranded in a hidden panel.
    bubble.current?.querySelector<HTMLElement>('button')?.focus()
  }

  return (
    <div className="assistant-chat">
      <Webchat
        clientId={CLIENT_ID}
        configuration={{
          botName: 'V-Rush helper',
          botDescription: 'Where things are in V-Rush, and computer vision basics.',
          composerPlaceholder: 'Ask where something is, or a CV question…',
          color: '#0d9488',
          themeMode: theme === 'light' ? 'light' : 'dark',
          variant: 'soft',
          headerVariant: 'glass',
          radius: 1.5,
          fontFamily: 'Outfit',
          botAvatar: `${window.location.origin}/favicon.svg`,
        }}
        // Botpress container styles beat class rules, so placement is inline (as in their docs).
        style={{
          display: open ? 'flex' : 'none',
          position: 'fixed',
          zIndex: 60,
          left: win.left,
          top: win.top,
          width: win.width,
          height: win.height,
          borderRadius: '1.1rem',
          overflow: 'hidden',
          boxShadow: 'var(--vr-shadow-lg), 0 0 0 1px rgb(167 139 250 / 0.35), 0 24px 60px -24px rgb(147 51 234 / 0.6)',
        }}
        aria-hidden={!open}
        {...({ closeWindow: closeChat } satisfies CloseWindowProp)}
      />
      <div
        ref={bubble}
        title="Drag to move"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          position: 'fixed',
          zIndex: 61,
          left: pos.x,
          top: pos.y,
          width: BUBBLE,
          height: BUBBLE,
          touchAction: 'none',
          cursor: 'grab',
        }}
      >
        <Fab
          // Fab drops className; inline style is how Botpress sizes it.
          style={{ width: BUBBLE, height: BUBBLE }}
          // Keyboard activation only (detail 0); pointer taps are handled in onPointerUp.
          onClick={(e: { detail: number }) => {
            if (e.detail === 0) setOpen((v) => !v)
          }}
          aria-label={open ? 'Close V-Rush helper' : 'Open V-Rush helper'}
          aria-expanded={open}
        />
      </div>
    </div>
  )
}
