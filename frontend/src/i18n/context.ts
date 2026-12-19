import { createContext, useContext } from 'react'

export type Lang = 'en' | 'ar'

export interface I18nValue {
  lang: Lang
  dir: 'ltr' | 'rtl'
  setLang: (lang: Lang) => void
  /** Translate an English UI string; falls back to English when no translation exists. */
  t: (english: string, vars?: Record<string, string | number>) => string
}

const fallback: I18nValue = {
  lang: 'en',
  dir: 'ltr',
  setLang: () => {},
  t: (english, vars) =>
    vars ? english.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : english,
}

export const I18nContext = createContext<I18nValue>(fallback)

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
