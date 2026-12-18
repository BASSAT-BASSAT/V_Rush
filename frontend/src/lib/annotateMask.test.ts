import { describe, expect, it } from 'vitest'
import { maskBBox, maskPixelsToAlpha, padBox, polygonClickAction, type Point } from './annotateMask'

describe('polygonClickAction', () => {
  const tri: Point[] = [[0, 0], [100, 0], [100, 100]]

  it('adds the first and far-away points', () => {
    expect(polygonClickAction([], [5, 5], 10)).toBe('add')
    expect(polygonClickAction(tri, [50, 80], 10)).toBe('add')
  })

  it('closes when clicking near the first point with 3+ points', () => {
    expect(polygonClickAction(tri, [4, 6], 10)).toBe('close')
    expect(polygonClickAction(tri.slice(0, 2), [4, 6], 10)).toBe('add')
  })

  it('skips a repeat of the last point (double-click)', () => {
    expect(polygonClickAction(tri, [101, 99], 10)).toBe('skip')
  })
})

describe('maskPixelsToAlpha', () => {
  it('maps black/white and transparent/white masks to white with alpha', () => {
    const px = new Uint8ClampedArray([
      0, 0, 0, 255, // opaque black -> transparent
      255, 255, 255, 255, // opaque white -> opaque
      255, 255, 255, 0, // transparent white -> transparent
    ])
    maskPixelsToAlpha(px)
    expect([px[3], px[7], px[11]]).toEqual([0, 255, 0])
    expect([px[0], px[1], px[2]]).toEqual([255, 255, 255])
  })
})

describe('maskBBox and padBox', () => {
  it('finds the box and area of opaque pixels', () => {
    const w = 4
    const h = 3
    const px = new Uint8ClampedArray(w * h * 4)
    for (const [x, y] of [[1, 1], [2, 1], [2, 2]]) px[(y * w + x) * 4 + 3] = 255
    expect(maskBBox(px, w, h)).toEqual({ bbox: [1, 1, 3, 3], area: 3 })
    expect(maskBBox(new Uint8ClampedArray(w * h * 4), w, h)).toBeNull()
  })

  it('pads by a fraction and clamps to the image', () => {
    expect(padBox([10, 10, 30, 50], 0.1, 100, 100)).toEqual([8, 6, 32, 54])
    expect(padBox([0, 0, 100, 100], 0.1, 100, 100)).toEqual([0, 0, 100, 100])
  })
})
