import { describe, expect, it } from 'vitest'
import { commitHistory, initHistory, redoHistory, undoHistory } from './history'
import { buildShareUrl, decodeRecipeParam, encodeRecipeParam, SHARE_PARAM } from './shareLink'

describe('share links', () => {
  const recipe = {
    name: 'Edge study',
    steps: [
      { op: 'gaussian_blur', params: { ksize: 5, sigma: 1.2 } },
      { op: 'canny', params: { low: 50, high: 150 } },
    ],
  }

  it('round-trips a recipe through a URL-safe token', () => {
    const token = encodeRecipeParam(recipe)
    expect(token).toMatch(/^1[A-Za-z0-9_-]+$/)
    expect(decodeRecipeParam(token)).toEqual(recipe)
  })

  it('builds a studio URL with the token', () => {
    const url = new URL(buildShareUrl(recipe, 'https://example.test'))
    expect(url.pathname).toBe('/studio')
    expect(decodeRecipeParam(url.searchParams.get(SHARE_PARAM) ?? '')).toEqual(recipe)
  })

  it('rejects damaged tokens and unknown ops', () => {
    expect(() => decodeRecipeParam('1@@@')).toThrow(/damaged/)
    expect(() => decodeRecipeParam('x123')).toThrow(/not a V-Rush/)
    expect(() => decodeRecipeParam(encodeRecipeParam(recipe), new Set(['canny']))).toThrow(/unavailable operation/)
  })
})

describe('undo history', () => {
  it('undoes and redoes commits', () => {
    let h = initHistory(0)
    h = commitHistory(h, 1, { now: 0 })
    h = commitHistory(h, 2, { now: 5000 })
    h = undoHistory(h)
    expect(h.present).toBe(1)
    h = redoHistory(h)
    expect(h.present).toBe(2)
    h = undoHistory(undoHistory(h))
    expect(h.present).toBe(0)
    expect(undoHistory(h)).toBe(h)
  })

  it('coalesces rapid edits that share a tag', () => {
    let h = initHistory('')
    h = commitHistory(h, 'a', { tag: 'p1', now: 1000 })
    h = commitHistory(h, 'ab', { tag: 'p1', now: 1200 })
    h = commitHistory(h, 'abc', { tag: 'p1', now: 1400 })
    expect(h.past).toEqual([''])
    h = commitHistory(h, 'abcd', { tag: 'p2', now: 1500 })
    expect(h.past).toEqual(['', 'abc'])
  })

  it('drops the redo stack on a new commit and can skip recording', () => {
    let h = commitHistory(initHistory(1), 2, { now: 0 })
    h = undoHistory(h)
    h = commitHistory(h, 3, { now: 10_000 })
    expect(h.future).toEqual([])
    h = commitHistory(h, 4, { record: false })
    expect(h.past).toEqual([1])
    expect(h.present).toBe(4)
  })
})
