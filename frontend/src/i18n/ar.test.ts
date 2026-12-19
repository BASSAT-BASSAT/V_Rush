import { describe, expect, it } from 'vitest'
import { AR } from './ar'

// Raw source of every component/page, bundled by Vite at test time.
const SOURCES = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })

describe('Arabic dictionary', () => {
  it('translates every literal t() string used in the UI', () => {
    const missing = new Set<string>()
    expect(Object.keys(SOURCES).length).toBeGreaterThan(20)
    for (const text of Object.values(SOURCES)) {
      for (const m of text.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = m[1].replace(/\\'/g, "'")
        if (!(key in AR)) missing.add(key)
      }
      for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) if (!(m[1] in AR)) missing.add(m[1])
    }
    expect([...missing]).toEqual([])
  })

  it('keeps every {placeholder} of the English source', () => {
    for (const [en, ar] of Object.entries(AR)) {
      const want = (en.match(/\{\w+\}/g) ?? []).sort()
      expect((ar.match(/\{\w+\}/g) ?? []).sort(), en).toEqual(want)
    }
  })
})
