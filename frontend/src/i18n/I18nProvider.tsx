import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AR } from './ar'
import { I18nContext, type Lang } from './context'

const KEY = 'vrush-lang'

function initialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(KEY)
    if (saved === 'ar' || saved === 'en') return saved
  } catch {
    // storage blocked
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en'
}

/** Replace ``{name}`` placeholders. */
function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match))
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)

  useEffect(() => {
    const root = document.documentElement
    root.lang = lang
    root.dir = lang === 'ar' ? 'rtl' : 'ltr'
    try {
      window.localStorage.setItem(KEY, lang)
    } catch {
      // storage blocked
    }
  }, [lang])

  const setLang = useCallback((next: Lang) => setLangState(next), [])
  const t = useCallback(
    (english: string, vars?: Record<string, string | number>) =>
      fill(lang === 'ar' ? (AR[english] ?? english) : english, vars),
    [lang],
  )

  const value = useMemo(() => ({ lang, dir: lang === 'ar' ? ('rtl' as const) : ('ltr' as const), setLang, t }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
