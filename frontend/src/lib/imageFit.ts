export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** Where an `object-fit: contain` image actually paints inside its element box. */
export function containRect(box: Rect, naturalWidth: number, naturalHeight: number): Rect {
  if (naturalWidth <= 0 || naturalHeight <= 0 || box.width <= 0 || box.height <= 0) return box
  const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight)
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  }
}

/** Client point → fraction (0–1, unclamped) of the painted image rect. */
export function pointToFrac(painted: Rect, clientX: number, clientY: number): { fx: number; fy: number } | null {
  if (painted.width <= 0 || painted.height <= 0) return null
  return {
    fx: (clientX - painted.left) / painted.width,
    fy: (clientY - painted.top) / painted.height,
  }
}
