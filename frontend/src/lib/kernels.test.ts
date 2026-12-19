import { describe, expect, it } from 'vitest'
import { gaussian1d, kernelForOp, opencvDocUrl, sobelX } from './kernels'

describe('kernels', () => {
  it('matches OpenCV getGaussianKernel for ksize 3, sigma 0', () => {
    const g = gaussian1d(3, 0)
    expect(g[0]).toBeCloseTo(0.25, 6)
    expect(g[1]).toBeCloseTo(0.5, 6)
  })

  it('builds the 3x3 Sobel Gx kernel', () => {
    expect(sobelX(3)).toEqual([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]])
  })

  it('normalizes blur kernels', () => {
    const view = kernelForOp('gaussian_blur', { ksize: 5, sigma: 1.5 })
    const sum = view!.matrix.flat().reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(1, 6)
    expect(kernelForOp('canny', {})).toBeNull()
  })

  it('links op families to OpenCV docs', () => {
    expect(opencvDocUrl('morph_open')).toContain('morphological')
    expect(opencvDocUrl('unknown_op')).toBeNull()
  })
})
