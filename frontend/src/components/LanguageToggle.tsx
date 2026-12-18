import { Languages } from 'lucide-react'
import { useI18n } from '../i18n/context'

export function LanguageToggle() {
  const { lang, setLang } = useI18n()
  const next = lang === 'ar' ? 'en' : 'ar'
  return (
    <button
      type="button"
      className="lang-toggle"
      onClick={() => setLang(next)}
      aria-label={next === 'ar' ? 'التبديل إلى العربية' : 'Switch to English'}
      title={next === 'ar' ? 'العربية' : 'English'}
    >
      <Languages size={16} aria-hidden />
      <span lang={next}>{next === 'ar' ? 'عربي' : 'EN'}</span>
    </button>
  )
}
