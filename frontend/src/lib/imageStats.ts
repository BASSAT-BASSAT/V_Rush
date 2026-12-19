import type { ImageStats } from '../types/cv'
import { statsInWorker } from './pixelClient'

export { computeStatsFromImageData } from './pixelMath'

/**
 * Compute stats from a File / Blob. Downsamples to max 1024×1024 for speed and runs in
 * a Web Worker when the browser supports OffscreenCanvas (main-thread fallback otherwise).
 */
export async function computeImageStats(source: Blob, maxDim = 1024): Promise<ImageStats> {
  return statsInWorker(source, maxDim)
}
