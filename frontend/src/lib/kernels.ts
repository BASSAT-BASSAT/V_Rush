/**
 * Convolution kernels the backend applies, rebuilt in the browser so the
 * "Explain" panel can show the actual numbers for the current parameters.
 * Mirrors OpenCV's conventions (e.g. getGaussianKernel's sigma-from-ksize rule).
 */

export interface KernelView {
  title: string
  matrix: number[][]
  /** Short note on how the kernel is applied. */
  note: string
}

const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

const odd = (k: number, lo = 1, hi = 15): number => {
  let n = Math.round(Math.min(hi, Math.max(lo, k)))
  if (n % 2 === 0) n += 1
  return Math.min(hi, n)
}

/** 1-D Gaussian weights as OpenCV builds them (sigma ≤ 0 → derived from ksize). */
/** OpenCV's hard-coded small kernels, used when sigma ≤ 0 (getGaussianKernel). */
const SMALL_GAUSSIAN: Record<number, number[]> = {
  1: [1],
  3: [0.25, 0.5, 0.25],
  5: [0.0625, 0.25, 0.375, 0.25, 0.0625],
  7: [0.03125, 0.109375, 0.21875, 0.28125, 0.21875, 0.109375, 0.03125],
}

export function gaussian1d(ksize: number, sigma: number): number[] {
  const k = odd(ksize)
  if (sigma <= 0 && SMALL_GAUSSIAN[k]) return SMALL_GAUSSIAN[k]
  const s = sigma > 0 ? sigma : 0.3 * ((k - 1) * 0.5 - 1) + 0.8
  const half = (k - 1) / 2
  const raw = Array.from({ length: k }, (_, i) => Math.exp(-((i - half) ** 2) / (2 * s * s)))
  const sum = raw.reduce((a, b) => a + b, 0)
  return raw.map((v) => v / sum)
}

function outer(a: number[], b: number[]): number[][] {
  return a.map((x) => b.map((y) => x * y))
}

/** OpenCV Sobel coefficients: binomial smoothing row × derivative row (getDerivKernels). */
const SOBEL_SMOOTH: Record<number, number[]> = { 3: [1, 2, 1], 5: [1, 4, 6, 4, 1], 7: [1, 6, 15, 20, 15, 6, 1] }
const SOBEL_DERIV: Record<number, number[]> = { 3: [-1, 0, 1], 5: [-1, -2, 0, 2, 1], 7: [-1, -4, -5, 0, 5, 4, 1] }

export function sobelX(k: number): number[][] {
  const size = odd(k, 3, 7)
  return outer(SOBEL_SMOOTH[size], SOBEL_DERIV[size])
}

export function kernelForOp(op: string, params: Record<string, unknown>): KernelView | null {
  switch (op) {
    case 'gaussian_blur': {
      const g = gaussian1d(num(params.ksize, 5), num(params.sigma, 0))
      return { title: `Gaussian ${g.length}×${g.length}`, matrix: outer(g, g), note: 'Separable: a 1-D Gaussian along x, then along y. Weights sum to 1.' }
    }
    case 'box_blur': {
      const k = odd(num(params.ksize, 5))
      return { title: `Box ${k}×${k}`, matrix: Array.from({ length: k }, () => Array(k).fill(1 / (k * k))), note: 'Every neighbour counts equally — the plain average.' }
    }
    case 'sobel_magnitude': {
      const gx = sobelX(num(params.ksize, 3))
      return { title: `Sobel Gx ${gx.length}×${gx.length}`, matrix: gx, note: 'Gy is the transpose. Output is √(Gx² + Gy²).' }
    }
    case 'scharr_magnitude':
      return { title: 'Scharr Gx 3×3', matrix: [[-3, 0, 3], [-10, 0, 10], [-3, 0, 3]], note: 'More rotation-invariant than 3×3 Sobel. Gy is the transpose.' }
    case 'prewitt':
      return { title: 'Prewitt Gx 3×3', matrix: [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]], note: 'Unweighted derivative. Gy is the transpose.' }
    case 'roberts':
      return { title: 'Roberts cross 2×2', matrix: [[1, 0], [0, -1]], note: 'Diagonal differences; the second kernel is [[0, 1], [−1, 0]].' }
    case 'laplacian': {
      const k = num(params.ksize, 3)
      const matrix = k <= 1 ? [[0, 1, 0], [1, -4, 1], [0, 1, 0]] : [[2, 0, 2], [0, -8, 0], [2, 0, 2]]
      return { title: `Laplacian (ksize ${k <= 1 ? 1 : 3})`, matrix, note: 'Second derivative: zero in flat areas, strong response at edges and fine detail.' }
    }
    case 'unsharp_mask': {
      const g = gaussian1d(5, 0)
      const blur = outer(g, g)
      const amount = num(params.amount, 1)
      const matrix = blur.map((row, i) => row.map((v, j) => (i === 2 && j === 2 ? 1 + amount : 0) - amount * v))
      return { title: 'Unsharp (additive, 5×5)', matrix, note: 'Image + amount × (image − blur). Shown for additive mode.' }
    }
    case 'median_blur': {
      const k = odd(num(params.ksize, 5), 3, 15)
      return { title: `Median ${k}×${k} window`, matrix: Array.from({ length: k }, () => Array(k).fill(1)), note: 'Not a convolution: each pixel becomes the median of this window.' }
    }
    default:
      return null
  }
}

/** Official OpenCV documentation for the function behind each op family. */
const DOCS: Array<[RegExp, string]> = [
  [/^gaussian_blur$|^box_blur$|^median_blur$|^bilateral_filter$/, 'https://docs.opencv.org/4.x/d4/d13/tutorial_py_filtering.html'],
  [/^canny$/, 'https://docs.opencv.org/4.x/da/d22/tutorial_py_canny.html'],
  [/^(sobel|scharr)_magnitude$|^laplacian$|^directional_gradient$|^prewitt$|^roberts$/, 'https://docs.opencv.org/4.x/d5/d0f/tutorial_py_gradients.html'],
  [/^morph_/, 'https://docs.opencv.org/4.x/d9/d61/tutorial_py_morphological_ops.html'],
  [/^threshold_|^adaptive_/, 'https://docs.opencv.org/4.x/d7/d4d/tutorial_py_thresholding.html'],
  [/^clahe$|^equalize_histogram$/, 'https://docs.opencv.org/4.x/d5/daf/tutorial_py_histogram_equalization.html'],
  [/^dft_|^frequency_/, 'https://docs.opencv.org/4.x/de/dbc/tutorial_py_fourier_transform.html'],
  [/^nl_means_/, 'https://docs.opencv.org/4.x/d5/d69/tutorial_py_non_local_means.html'],
  [/^kmeans$/, 'https://docs.opencv.org/4.x/d1/d5c/tutorial_py_kmeans_opencv.html'],
  [/^watershed$/, 'https://docs.opencv.org/4.x/d3/db4/tutorial_py_watershed.html'],
  [/^grabcut$/, 'https://docs.opencv.org/4.x/d8/d83/tutorial_py_grabcut.html'],
  [/^rotate$|^translate$|^shear$|^resize$|^flip$|^crop_fraction$/, 'https://docs.opencv.org/4.x/da/d6e/tutorial_py_geometric_transformations.html'],
  [/^pyramid_/, 'https://docs.opencv.org/4.x/dc/dff/tutorial_py_pyramids.html'],
  [/^color_|^to_grayscale$|^extract_channel$/, 'https://docs.opencv.org/4.x/df/d9d/tutorial_py_colorspaces.html'],
  [/^gabor$/, 'https://docs.opencv.org/4.x/d4/d86/group__imgproc__filter.html#gae84c92d248183bd92fa713ce51cc3599'],
  [/^connected_blobs$/, 'https://docs.opencv.org/4.x/d3/dc0/group__imgproc__shape.html#gaedef8c7340499ca391d459122e51bef5'],
  [/^yolo26_detect$/, 'https://docs.opencv.org/4.x/d6/d0f/group__dnn.html'],
]

export function opencvDocUrl(op: string): string | null {
  return DOCS.find(([re]) => re.test(op))?.[1] ?? null
}
