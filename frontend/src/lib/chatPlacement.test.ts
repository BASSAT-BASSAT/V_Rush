import { describe, expect, it } from 'vitest'
import { BUBBLE, chatWindowRect, clampBubble } from './chatPlacement'

const vp = { w: 1440, h: 900 }

describe('clampBubble', () => {
  it('keeps the bubble inside the viewport', () => {
    expect(clampBubble({ x: -50, y: 5000 }, vp)).toEqual({ x: 8, y: 900 - BUBBLE - 8 })
    expect(clampBubble({ x: 700, y: 400 }, vp)).toEqual({ x: 700, y: 400 })
  })
})

describe('chatWindowRect', () => {
  it('opens above a bubble in the bottom-right corner', () => {
    const r = chatWindowRect({ x: 1364, y: 824 }, vp)
    expect(r.top + r.height).toBeLessThanOrEqual(824)
    expect(r.left + r.width).toBe(1364 + BUBBLE)
  })

  it('opens below a bubble near the top and stays on screen', () => {
    const r = chatWindowRect({ x: 8, y: 8 }, vp)
    expect(r.top).toBeGreaterThan(8 + BUBBLE)
    expect(r.left).toBe(8)
    expect(r.top + r.height).toBeLessThanOrEqual(900 - 8)
  })

  it('fits a phone screen', () => {
    const phone = { w: 390, h: 844 }
    const r = chatWindowRect(clampBubble({ x: 999, y: 999 }, phone), phone)
    expect(r.left).toBeGreaterThanOrEqual(8)
    expect(r.left + r.width).toBeLessThanOrEqual(390 - 8)
    expect(r.top).toBeGreaterThanOrEqual(8)
  })
})
