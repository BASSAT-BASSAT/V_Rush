/** Pure helpers for the Annotate segmentation tools (polygon clicks, mask pixels). */

export type Point = [number, number]

/**
 * What a polygon-tool click should do: close the ring when it lands on the first point,
 * skip it when it repeats the last point (the second click of a double-click), else add it.
 * `tolerance` is in image pixels.
 */
export function polygonClickAction(
  draft: Point[],
  point: Point,
  tolerance: number,
): 'add' | 'close' | 'skip' {
  const near = (p: Point) => Math.hypot(p[0] - point[0], p[1] - point[1]) <= tolerance
  if (draft.length >= 3 && near(draft[0])) return 'close'
  if (draft.length > 0 && near(draft[draft.length - 1])) return 'skip'
  return 'add'
}

/**
 * In place: turn RGBA mask pixels into white paint whose alpha is the mask value.
 * Handles both opaque black/white masks (MobileSAM) and transparent/white brush masks.
 */
export function maskPixelsToAlpha(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    data[i + 3] = Math.round((luma * data[i + 3]) / 255)
    data[i] = data[i + 1] = data[i + 2] = 255
  }
}

/** Canvas where mask foreground is opaque white and background transparent. */
export function maskAlphaCanvas(img: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.drawImage(img, 0, 0, width, height)
  const pixels = ctx.getImageData(0, 0, width, height)
  maskPixelsToAlpha(pixels.data)
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

export type Box = [number, number, number, number]

/** Bounding box [x1, y1, x2, y2] (exclusive max) and pixel count of the mask in RGBA alpha data. */
export function maskBBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { bbox: Box; area: number } | null {
  let x1 = width
  let y1 = height
  let x2 = -1
  let y2 = -1
  let area = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue
      area++
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
    }
  }
  return area === 0 ? null : { bbox: [x1, y1, x2 + 1, y2 + 1], area }
}

/** Grow a box by `frac` of its size on every side, clamped to the image. */
export function padBox([x1, y1, x2, y2]: Box, frac: number, width: number, height: number): Box {
  const px = (x2 - x1) * frac
  const py = (y2 - y1) * frac
  return [Math.max(0, x1 - px), Math.max(0, y1 - py), Math.min(width, x2 + px), Math.min(height, y2 + py)]
}

/** Alpha canvas (white = mask) for a segmentation: its raster mask plus any polygon rings. */
export async function segmentationAlphaCanvas(
  seg: { maskDataUrl: string | null; polygons: Point[][] },
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  let canvas: HTMLCanvasElement
  if (seg.maskDataUrl) {
    const img = new Image()
    img.src = seg.maskDataUrl
    await img.decode()
    canvas = maskAlphaCanvas(img, width, height)
  } else {
    canvas = Object.assign(document.createElement('canvas'), { width, height })
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = '#fff'
  for (const ring of seg.polygons) {
    if (ring.length < 3) continue
    ctx.beginPath()
    ctx.moveTo(ring[0][0], ring[0][1])
    for (const [x, y] of ring.slice(1)) ctx.lineTo(x, y)
    ctx.closePath()
    ctx.fill()
  }
  return canvas
}
