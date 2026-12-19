/** Bubble size in CSS px. */
export const BUBBLE = 56
const MARGIN = 8
const GAP = 12

type Point = { x: number; y: number }
type Viewport = { w: number; h: number }

/** Keep the bubble's top-left corner fully inside the viewport. */
export function clampBubble(p: Point, vp: Viewport): Point {
  return {
    x: Math.min(Math.max(MARGIN, p.x), Math.max(MARGIN, vp.w - BUBBLE - MARGIN)),
    y: Math.min(Math.max(MARGIN, p.y), Math.max(MARGIN, vp.h - BUBBLE - MARGIN)),
  }
}

/**
 * Chat window next to the bubble: above it when there is room (else below), right edge aligned
 * with the bubble, and always clamped inside the viewport.
 */
export function chatWindowRect(bubble: Point, vp: Viewport) {
  const width = Math.min(384, vp.w - 2 * MARGIN)
  const height = Math.min(576, vp.h - BUBBLE - GAP - 2 * MARGIN)
  const left = Math.min(Math.max(MARGIN, bubble.x + BUBBLE - width), vp.w - width - MARGIN)
  const above = bubble.y - GAP - height
  const top = above >= MARGIN ? above : Math.min(bubble.y + BUBBLE + GAP, vp.h - height - MARGIN)
  return { left, top, width, height }
}

/** localStorage key for the bubble's dragged position. */
export const BUBBLE_STORAGE_KEY = 'vrush.chatBubble'

/** Saved bubble position (clamped to the current window), else the bottom-right corner. */
export function savedBubblePosition(vp: Viewport = { w: window.innerWidth, h: window.innerHeight }): Point {
  try {
    const saved = JSON.parse(localStorage.getItem(BUBBLE_STORAGE_KEY) ?? 'null') as Point | null
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return clampBubble(saved, vp)
  } catch {
    /* corrupt value: fall back to the default corner */
  }
  return clampBubble({ x: vp.w - BUBBLE - 20, y: vp.h - BUBBLE - 20 }, vp)
}
