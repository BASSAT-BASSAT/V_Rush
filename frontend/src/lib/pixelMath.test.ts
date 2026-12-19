import { describe, expect, it } from 'vitest'
import { computeStatsFromImageData, diffImageData } from './pixelMath'
import { sweepValues } from './sweep'

function solid(w: number, h: number, rgb: [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < out.length; i += 4) {
    out[i] = rgb[0]
    out[i + 1] = rgb[1]
    out[i + 2] = rgb[2]
    out[i + 3] = 255
  }
  return out
}

describe('pixel math', () => {
  it('computes moments and histograms', () => {
    const stats = computeStatsFromImageData(solid(4, 2, [10, 20, 30]), 4, 2)
    expect(stats.mean).toEqual([10, 20, 30])
    expect(stats.std).toEqual([0, 0, 0])
    expect(stats.histogram_rgb.r[10]).toBe(8)
    expect(stats.histogram_gray.reduce((a, b) => a + b, 0)).toBe(8)
  })

  it('reports identical images as infinite PSNR', () => {
    const a = solid(3, 3, [100, 100, 100])
    const diff = diffImageData(a, a, 3, 3)
    expect(diff.meanAbsDiff).toBe(0)
    expect(diff.psnr).toBe(Number.POSITIVE_INFINITY)
    expect(diff.changedFraction).toBe(0)
  })

  it('measures differences', () => {
    const diff = diffImageData(solid(2, 2, [0, 0, 0]), solid(2, 2, [255, 255, 255]), 2, 2)
    expect(diff.meanAbsDiff).toBe(255)
    expect(diff.psnr).toBeCloseTo(0, 5)
    expect(diff.changedFraction).toBe(1)
    expect(diff.heatmap[3]).toBe(255)
  })

  it('rejects mismatched sizes', () => {
    expect(() => diffImageData(solid(2, 2, [0, 0, 0]), solid(3, 3, [0, 0, 0]), 2, 2)).toThrow()
  })
})

describe('sweep values', () => {
  it('spaces values evenly and keeps kernels odd', () => {
    expect(sweepValues(0, 1, 3, false, false)).toEqual([0, 0.5, 1])
    expect(sweepValues(3, 11, 5, true, true)).toEqual([3, 5, 7, 9, 11])
    expect(sweepValues(1, 2, 50, true, false)).toEqual([1, 2])
  })
})
