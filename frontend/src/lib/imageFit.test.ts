import { describe, expect, it } from 'vitest'
import { containRect, pointToFrac } from './imageFit'

describe('containRect', () => {
  it('letterboxes a wide image vertically inside a tall box', () => {
    // 1800×1201 image in a 240×218 box: scale = 240/1800, painted height ≈ 160
    const r = containRect({ left: 10, top: 20, width: 240, height: 218 }, 1800, 1201)
    expect(r.left).toBeCloseTo(10)
    expect(r.width).toBeCloseTo(240)
    expect(r.height).toBeCloseTo(160.13, 1)
    expect(r.top).toBeCloseTo(20 + (218 - 160.13) / 2, 1)
  })

  it('pillarboxes a tall image horizontally', () => {
    const r = containRect({ left: 0, top: 0, width: 400, height: 200 }, 100, 200)
    expect(r).toEqual({ left: 150, top: 0, width: 100, height: 200 })
  })

  it('maps a click on the painted image back to the image fraction', () => {
    const painted = containRect({ left: 0, top: 0, width: 240, height: 218 }, 1800, 1201)
    // pixel (1100, 1000) of the source image
    const s = painted.width / 1800
    const hit = pointToFrac(painted, painted.left + 1100 * s, painted.top + 1000 * s)
    expect(hit?.fx).toBeCloseTo(1100 / 1800)
    expect(hit?.fy).toBeCloseTo(1000 / 1201)
  })

  it('reports clicks in the letterbox as outside 0–1', () => {
    const painted = containRect({ left: 0, top: 0, width: 240, height: 218 }, 1800, 1201)
    expect(pointToFrac(painted, 120, 2)!.fy).toBeLessThan(0)
  })
})
