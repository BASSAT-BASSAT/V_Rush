import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Fab, Webchat } from '@botpress/webchat'
import { useTheme } from '../hooks/useTheme'
import { chatWindowRect, clampBubble, BUBBLE } from '../lib/chatPlacement'

/** Botpress webchat client ID (public; identifies the bot's webchat, grants no account access). */
const CLIENT_ID = import.meta.env.VITE_BOTPRESS_CLIENT_ID as string | undefined
const STORAGE_KEY = 'vrush.chatBubble'
const DRAG_THRESHOLD = 5

function viewport() {
  return { w: window.innerWidth, h: window.innerHeight }
}

function initialPosition() {
  const vp = viewport()
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { x: number; y: number } | null
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return clampBubble(saved, vp)
  } catch {
    /* corrupt value: fall back to the default corner */
  }
  return clampBubble({ x: vp.w - BUBBLE - 20, y: vp.h - BUBBLE - 20 }, vp)
}

/** Floating V-Rush helper: answers "where is X" and basic computer vision questions. Drag the bubble to move it. */
export default function AssistantChat() {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(initialPosition)
  const [vp, setVp] = useState(viewport)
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p))
      return p
    })
  }

  const win = chatWindowRect(pos, vp)

  return (
    <div className="assistant-chat">
      <Webchat
        clientId={CLIENT_ID}
        configuration={{
          botName: 'V-Rush helper',
          botDescription: 'Where things are in V-Rush, and computer vision basics.',
          composerPlaceholder: 'Ask where something is, or a CV question…',
          color: '#7c5cff',
          themeMode: theme === 'light' ? 'light' : 'dark',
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
          borderRadius: '0.75rem',
          overflow: 'hidden',
          boxShadow: 'var(--vr-shadow-lg)',
        }}
        aria-hidden={!open}
      />
      <div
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
