import crosswalkUrl from '../assets/vision-crosswalk.webp'
import industrialUrl from '../assets/vision-industrial.webp'
import intersectionUrl from '../assets/vision-intersection.webp'
import type { OpInfo, PipelineStepUI, ProcessResponse } from '../types/cv'

/** Sample photos bundled with the app (Pexels License, see assets/PROVENANCE.md). */
export const SAMPLE_IMAGES = {
  crosswalk: { url: crosswalkUrl, name: 'crosswalk.webp' },
  industrial: { url: industrialUrl, name: 'industrial.webp' },
  intersection: { url: intersectionUrl, name: 'intersection.webp' },
} as const
export type SampleImageId = keyof typeof SAMPLE_IMAGES

export interface ExampleStep {
  op: string
  /** Overrides merged onto the op's server defaults, so examples survive new parameters. */
  params?: Record<string, unknown>
}

export interface LessonCheck {
  pass: boolean
  message: string
}

export interface StudioExample {
  id: string
  title: string
  summary: string
  image: SampleImageId
  mode: 'classical' | 'ml'
  steps: ExampleStep[]
  /** Guided lessons only: what to do, a hint, and a check against the real run result. */
  lesson?: {
    number: number
    goal: string
    hint: string
    /** Steps given to the learner (may be deliberately incomplete or badly tuned). */
    starter: ExampleStep[]
    check: (result: ProcessResponse, steps: Array<{ op: string }>) => LessonCheck
  }
}

function binaryShare(result: ProcessResponse): number {
  const h = result.after_stats?.histogram_gray
  if (!h) return 0
  const total = h.reduce((a, b) => a + b, 0) || 1
  return (h[0] + h[255]) / total
}

function hasOp(steps: Array<{ op: string }>, op: string): boolean {
  return steps.some((step) => step.op === op)
}

export const STUDIO_EXAMPLES: StudioExample[] = [
  {
    id: 'edge-study',
    title: 'Canny edge study',
    summary: 'Smooth first, then trace edges — compare with and without the blur.',
    image: 'intersection',
    mode: 'classical',
    steps: [{ op: 'to_grayscale' }, { op: 'gaussian_blur', params: { ksize: 5 } }, { op: 'canny', params: { threshold1: 60, threshold2: 160 } }],
  },
  {
    id: 'denoise-compare',
    title: 'Denoise comparison',
    summary: 'Add salt-and-pepper noise, then remove it with a median filter.',
    image: 'crosswalk',
    mode: 'classical',
    steps: [{ op: 'add_salt_pepper', params: { ratio: 0.04 } }, { op: 'median_blur', params: { ksize: 5 } }],
  },
  {
    id: 'low-light',
    title: 'Low-light contrast',
    summary: 'CLAHE lifts local contrast without blowing out highlights.',
    image: 'industrial',
    mode: 'classical',
    steps: [{ op: 'gamma', params: { gamma: 1.4 } }, { op: 'clahe', params: { clip_limit: 2.5, tile_grid_size: 8 } }],
  },
  {
    id: 'kmeans-posterize',
    title: 'Colour segmentation',
    summary: 'Bilateral smoothing keeps edges, then K-Means groups pixels into 5 colours.',
    image: 'crosswalk',
    mode: 'classical',
    steps: [{ op: 'bilateral_filter' }, { op: 'kmeans', params: { k: 5 } }],
  },
  {
    id: 'frequency',
    title: 'Frequency domain',
    summary: 'Look at the magnitude spectrum of a city scene.',
    image: 'intersection',
    mode: 'classical',
    steps: [{ op: 'to_grayscale' }, { op: 'dft_magnitude_spectrum' }],
  },
  {
    id: 'count-objects',
    title: 'Detect objects with YOLO',
    summary: 'Run YOLO26 on a busy intersection; boxes appear in the detections list.',
    image: 'intersection',
    mode: 'ml',
    steps: [{ op: 'yolo26_detect', params: { conf: 0.3 } }],
  },
  // ---- Guided lessons -------------------------------------------------------------------------
  {
    id: 'lesson-1-grayscale',
    title: 'Lesson 1 · Intensity',
    summary: 'Pixels, channels and the histogram.',
    image: 'industrial',
    mode: 'classical',
    steps: [{ op: 'to_grayscale' }, { op: 'equalize_histogram' }],
    lesson: {
      number: 1,
      goal: 'Turn the photo grayscale, then stretch its histogram so it uses the full 0–255 range.',
      hint: 'Add “Equalize histogram” after the grayscale step and open the histogram panel.',
      starter: [{ op: 'to_grayscale' }],
      check: (result) => {
        const s = result.after_stats
        if (!s) return { pass: false, message: 'Run the pipeline first.' }
        const [r, g, b] = s.mean
        const gray = Math.abs(r - g) < 1 && Math.abs(g - b) < 1
        const range = Math.min(...s.max) - Math.max(...s.min)
        if (!gray) return { pass: false, message: 'The output still has colour — the channels differ.' }
        if (range < 250) return { pass: false, message: `Range is ${range}; aim for nearly 0–255.` }
        return { pass: true, message: 'Grayscale with a full dynamic range. Compare the before/after histograms.' }
      },
    },
  },
  {
    id: 'lesson-2-noise',
    title: 'Lesson 2 · Filtering noise',
    summary: 'Pick the right filter for impulse noise.',
    image: 'crosswalk',
    mode: 'classical',
    steps: [{ op: 'add_salt_pepper', params: { ratio: 0.05 } }, { op: 'median_blur', params: { ksize: 5 } }],
    lesson: {
      number: 2,
      goal: 'Salt-and-pepper noise has been added. Remove the white and black specks.',
      hint: 'A Gaussian blur smears the specks; a median filter replaces them with a neighbour.',
      starter: [{ op: 'add_salt_pepper', params: { ratio: 0.05 } }],
      check: (result, steps) => {
        const h = result.after_stats?.histogram_gray
        if (!h) return { pass: false, message: 'Run the pipeline first.' }
        const total = h.reduce((a, b) => a + b, 0) || 1
        const extremes = (h[0] + h[255]) / total
        if (extremes > 0.02) {
          return { pass: false, message: `${(extremes * 100).toFixed(1)}% of pixels are still pure black/white specks.` }
        }
        if (!hasOp(steps, 'median_blur') && !hasOp(steps, 'nl_means_color')) {
          return { pass: true, message: 'The specks are gone — now try a median filter and compare edge sharpness.' }
        }
        return { pass: true, message: 'Clean. The median filter removed the impulses and kept edges.' }
      },
    },
  },
  {
    id: 'lesson-3-morphology',
    title: 'Lesson 3 · Morphology',
    summary: 'Threshold, then clean the binary mask.',
    image: 'industrial',
    mode: 'classical',
    steps: [{ op: 'to_grayscale' }, { op: 'threshold_otsu' }, { op: 'morph_open', params: { ksize: 5 } }],
    lesson: {
      number: 3,
      goal: 'Make a clean binary mask: threshold automatically, then remove small specks.',
      hint: 'Otsu picks the threshold for you; “Open” (erode then dilate) removes small blobs.',
      starter: [{ op: 'to_grayscale' }],
      check: (result, steps) => {
        if (binaryShare(result) < 0.98) return { pass: false, message: 'The output is not binary yet — add a threshold.' }
        if (!hasOp(steps, 'morph_open') && !hasOp(steps, 'morph_close')) {
          return { pass: false, message: 'Binary, but noisy. Add a morphological Open or Close.' }
        }
        return { pass: true, message: 'A clean binary mask. Try a bigger kernel and watch thin parts vanish.' }
      },
    },
  },
  {
    id: 'lesson-4-edges',
    title: 'Lesson 4 · Edge detection',
    summary: 'Tune Canny thresholds.',
    image: 'intersection',
    mode: 'classical',
    steps: [{ op: 'to_grayscale' }, { op: 'gaussian_blur', params: { ksize: 5 } }, { op: 'canny', params: { threshold1: 80, threshold2: 200 } }],
    lesson: {
      number: 4,
      goal: 'Get an edge map where 4–12% of pixels are edges — not noise, not empty.',
      hint: 'Use Parameter sweep on threshold1 to find a good value quickly.',
      starter: [{ op: 'to_grayscale' }, { op: 'canny', params: { threshold1: 5, threshold2: 20 } }],
      check: (result, steps) => {
        const h = result.after_stats?.histogram_gray
        if (!h || !hasOp(steps, 'canny')) return { pass: false, message: 'Keep a Canny step and run.' }
        const total = h.reduce((a, b) => a + b, 0) || 1
        const edges = h[255] / total
        const pct = (edges * 100).toFixed(1)
        if (edges > 0.12) return { pass: false, message: `${pct}% edges — too noisy. Raise the thresholds or blur first.` }
        if (edges < 0.04) return { pass: false, message: `${pct}% edges — too sparse. Lower the thresholds.` }
        return { pass: true, message: `${pct}% edge pixels — a usable edge map.` }
      },
    },
  },
]

export function exampleById(id: string): StudioExample | undefined {
  return STUDIO_EXAMPLES.find((example) => example.id === id)
}

/** Expand example steps to UI steps using each op's server defaults. */
export function exampleToUiSteps(steps: ExampleStep[], opsById: Map<string, OpInfo>): PipelineStepUI[] {
  return steps
    .filter((step) => opsById.has(step.op))
    .map((step) => ({
      key: crypto.randomUUID(),
      op: step.op,
      paramsJson: JSON.stringify({ ...(opsById.get(step.op)?.default_params ?? {}), ...(step.params ?? {}) }, null, 2),
    }))
}

export async function loadSampleImage(id: SampleImageId): Promise<File> {
  const sample = SAMPLE_IMAGES[id]
  const res = await fetch(sample.url)
  if (!res.ok) throw new Error(`Could not load sample image (${res.status}).`)
  const blob = await res.blob()
  return new File([blob], sample.name, { type: blob.type || 'image/webp' })
}

const LESSON_PROGRESS_KEY = 'vrush-lessons-v1'

export function readLessonProgress(): Record<string, string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LESSON_PROGRESS_KEY) || '{}')
    return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function markLessonDone(id: string): Record<string, string> {
  const next = { ...readLessonProgress(), [id]: new Date().toISOString() }
  try {
    window.localStorage.setItem(LESSON_PROGRESS_KEY, JSON.stringify(next))
  } catch {
    // storage blocked; progress just isn't remembered
  }
  return next
}
