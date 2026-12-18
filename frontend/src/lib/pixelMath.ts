import type { ImageStats } from '../types/cv'

/** Histograms + per-channel moments from RGBA pixels. Pure: runs in a worker or on the main thread. */
export function computeStatsFromImageData(data: Uint8ClampedArray, width: number, height: number): ImageStats {
  const histR = new Array<number>(256).fill(0)
  const histG = new Array<number>(256).fill(0)
  const histB = new Array<number>(256).fill(0)
  const histGray = new Array<number>(256).fill(0)

  let sumR = 0
  let sumG = 0
  let sumB = 0
  let sum2R = 0
  let sum2G = 0
  let sum2B = 0
  let minR = 255
  let minG = 255
  let minB = 255
  let maxR = 0
  let maxG = 0
  let maxB = 0

  const n = Math.max(1, width * height)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    histR[r]++
    histG[g]++
    histB[b]++
    // OpenCV luminance (Y = 0.299 R + 0.587 G + 0.114 B).
    histGray[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++
    sumR += r
    sumG += g
    sumB += b
    sum2R += r * r
    sum2G += g * g
    sum2B += b * b
    if (r < minR) minR = r
    if (g < minG) minG = g
    if (b < minB) minB = b
    if (r > maxR) maxR = r
    if (g > maxG) maxG = g
    if (b > maxB) maxB = b
  }

  const meanR = sumR / n
  const meanG = sumG / n
  const meanB = sumB / n
  return {
    histogram_gray: histGray,
    histogram_rgb: { r: histR, g: histG, b: histB },
    mean: [meanR, meanG, meanB],
    std: [
      Math.sqrt(Math.max(0, sum2R / n - meanR * meanR)),
      Math.sqrt(Math.max(0, sum2G / n - meanG * meanG)),
      Math.sqrt(Math.max(0, sum2B / n - meanB * meanB)),
    ],
    min: [minR, minG, minB],
    max: [maxR, maxG, maxB],
    width,
    height,
  }
}

export interface DiffResult {
  /** RGBA heatmap of |A − B| (per-pixel max channel difference), same size as the inputs. */
  heatmap: Uint8ClampedArray
  width: number
  height: number
  /** Mean absolute difference over all RGB samples, 0–255. */
  meanAbsDiff: number
  /** Peak signal-to-noise ratio in dB; Infinity for identical images. */
  psnr: number
  /** Share of pixels whose max channel difference exceeds ``threshold``. */
  changedFraction: number
}

/** Perceptually ordered ramp (dark → violet → orange → yellow) for difference magnitude. */
function heatColor(t: number): [number, number, number] {
  const stops: Array<[number, number, number, number]> = [
    [0, 8, 8, 20],
    [0.25, 72, 20, 120],
    [0.5, 190, 40, 110],
    [0.75, 250, 130, 30],
    [1, 252, 240, 120],
  ]
  for (let i = 1; i < stops.length; i++) {
    const [p1, r1, g1, b1] = stops[i]
    if (t <= p1) {
      const [p0, r0, g0, b0] = stops[i - 1]
      const k = (t - p0) / (p1 - p0)
      return [r0 + (r1 - r0) * k, g0 + (g1 - g0) * k, b0 + (b1 - b0) * k]
    }
  }
  return [252, 240, 120]
}

/** Compare two equally sized RGBA buffers. ``gain`` stretches small differences so they are visible. */
export function diffImageData(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  height: number,
  options: { gain?: number; threshold?: number } = {},
): DiffResult {
  if (a.length !== b.length || a.length !== width * height * 4) {
    throw new Error('Images must have the same size to compare.')
  }
  const gain = options.gain ?? 4
  const threshold = options.threshold ?? 8
  const heatmap = new Uint8ClampedArray(a.length)
  let sumAbs = 0
  let sumSq = 0
  let changed = 0
  for (let i = 0; i < a.length; i += 4) {
    const dr = Math.abs(a[i] - b[i])
    const dg = Math.abs(a[i + 1] - b[i + 1])
    const db = Math.abs(a[i + 2] - b[i + 2])
    sumAbs += dr + dg + db
    sumSq += dr * dr + dg * dg + db * db
    const peak = Math.max(dr, dg, db)
    if (peak > threshold) changed++
    const [r, g, bl] = heatColor(Math.min(1, (peak * gain) / 255))
    heatmap[i] = r
    heatmap[i + 1] = g
    heatmap[i + 2] = bl
    heatmap[i + 3] = 255
  }
  const samples = Math.max(1, width * height * 3)
  const mse = sumSq / samples
  return {
    heatmap,
    width,
    height,
    meanAbsDiff: sumAbs / samples,
    psnr: mse === 0 ? Number.POSITIVE_INFINITY : 10 * Math.log10((255 * 255) / mse),
    changedFraction: changed / Math.max(1, width * height),
  }
}
