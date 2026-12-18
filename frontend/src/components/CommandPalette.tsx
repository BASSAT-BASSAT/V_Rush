import {
  ArrowRight,
  Compass,
  CornerDownLeft,
  Languages,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { isMlOp } from '../cv/mlOps'
import { START_TOUR_EVENT } from './StudioTour'
import { useTheme } from '../hooks/useTheme'
import { useI18n } from '../i18n/context'
import { isEditableTarget } from '../lib/keyboard'
import type { OpInfo } from '../types/cv'

export type PaletteRoute = { to: string; label: string; icon: LucideIcon }

type Item = {
  id: string
  group: 'pages' | 'ops' | 'actions'
  label: string
  hint?: string
  keywords: string
  icon: LucideIcon
  run: () => void
}

const MAX_OPS = 40

/** Rank: label starts with query > a word in the label starts with it > substring anywhere in label/keywords. */
function score(item: Item, q: string): number {
  if (!q) return 1
  const label = item.label.toLowerCase()
  if (label.startsWith(q)) return 4
  if (label.split(/[\s·/()-]+/).some((w) => w.startsWith(q))) return 3
  if (label.includes(q)) return 2
  if (item.keywords.includes(q)) return 1
  return 0
}

/** Ctrl/⌘+K: jump to any page, add any operation to Studio, or flip theme/language. */
export function CommandPalette({
  routes,
  ops,
  onOpen,
}: {
  routes: PaletteRoute[]
  ops: OpInfo[]
  /** Called each time the palette opens (the layout uses it to fetch ops lazily). */
  onOpen?: () => void
}) {
  const { t, lang, setLang } = useI18n()
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const show = () => {
    returnFocus.current = document.activeElement as HTMLElement | null
    setQuery('')
    setActive(0)
    setOpen(true)
    onOpen?.()
  }
  const close = () => {
    setOpen(false)
    returnFocus.current?.focus?.()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (open) close()
        else show()
      } else if (e.key === '/' && !open && !isEditableTarget(e.target)) {
        e.preventDefault()
        show()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  const items = useMemo<Item[]>(() => {
    const pages: Item[] = routes.map((r) => ({
      id: `page:${r.to}`,
      group: 'pages',
      label: r.label,
      hint: r.to,
      keywords: r.to,
      icon: r.icon,
      run: () => navigate(r.to),
    }))
    const actions: Item[] = [
      {
        id: 'act:theme',
        group: 'actions',
        label: theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme'),
        keywords: 'theme dark light mode',
        icon: theme === 'dark' ? Sun : Moon,
        run: toggle,
      },
      {
        id: 'act:lang',
        group: 'actions',
        label: lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English',
        keywords: 'language arabic english عربي',
        icon: Languages,
        run: () => setLang(lang === 'en' ? 'ar' : 'en'),
      },
      {
        id: 'act:tour',
        group: 'actions',
        label: t('Take the Studio tour'),
        keywords: 'tour help guide onboarding start',
        icon: Compass,
        run: () => {
          navigate('/studio')
          window.setTimeout(() => window.dispatchEvent(new Event(START_TOUR_EVENT)), 700)
        },
      },
      {
        id: 'act:intro',
        group: 'actions',
        label: t('Replay the intro animation'),
        keywords: 'intro splash animation logo',
        icon: Sparkles,
        run: () => window.location.assign('/?intro=1'),
      },
    ]
    const opItems: Item[] = ops.map((op) => ({
      id: `op:${op.id}`,
      group: 'ops',
      label: op.label || op.id,
      hint: isMlOp(op.id) ? t('Add to Lab') : t('Add to Studio'),
      keywords: `${op.id} ${op.category} ${op.description}`.toLowerCase(),
      icon: Plus,
      run: () => navigate(`${isMlOp(op.id) ? '/lab' : '/studio'}?add=${encodeURIComponent(op.id)}`),
    }))
    return [...pages, ...actions, ...opItems]
  }, [routes, ops, theme, lang, t, toggle, setLang, navigate])

  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    const ranked = items
      .map((item, i) => ({ item, s: score(item, q), i }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((r) => r.item)
    const ops = ranked.filter((r) => r.group === 'ops').slice(0, q ? MAX_OPS : 8)
    return [...ranked.filter((r) => r.group === 'pages'), ...ranked.filter((r) => r.group === 'actions'), ...ops]
  }, [items, q])

  const safeActive = Math.min(active, Math.max(0, results.length - 1))

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${safeActive}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [safeActive])

  const choose = (item: Item | undefined) => {
    if (!item) return
    setOpen(false)
    item.run()
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((safeActive + 1) % Math.max(1, results.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((safeActive - 1 + results.length) % Math.max(1, results.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(results[safeActive])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  }

  const groupTitle = { pages: t('Pages'), actions: t('Actions'), ops: t('Operations') }
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

  return (
    <>
      <button type="button" className="cmdk-trigger" onClick={show} aria-label={t('Search pages and operations')}>
        <Search size={16} aria-hidden />
        <span className="cmdk-trigger__text">{t('Search…')}</span>
        <kbd className="cmdk-trigger__kbd">{isMac ? '⌘' : 'Ctrl'} K</kbd>
      </button>

      {open &&
        createPortal(
          <div className="cmdk" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
            <div
              className="cmdk__panel"
              role="dialog"
              aria-modal="true"
              aria-label={t('Search pages and operations')}
              onKeyDown={onKeyDown}
            >
              <div className="cmdk__search">
                <Search size={18} aria-hidden />
                <input
                  ref={input}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setActive(0)
                  }}
                  placeholder={t('Search pages, operations, actions…')}
                  aria-label={t('Search pages and operations')}
                  aria-controls="cmdk-results"
                  aria-activedescendant={results[safeActive] ? `cmdk-${results[safeActive].id}` : undefined}
                  role="combobox"
                  aria-expanded="true"
                  autoComplete="off"
                  spellCheck={false}
                />
                <kbd>Esc</kbd>
              </div>

              <ul className="cmdk__list" id="cmdk-results" role="listbox" ref={list}>
                {results.length === 0 && (
                  <li className="cmdk__empty">
                    <Compass size={18} aria-hidden /> {t('No matches for “{q}”', { q: query })}
                  </li>
                )}
                {results.map((item, index) => {
                  const first = index === 0 || results[index - 1].group !== item.group
                  const Icon = item.icon
                  return (
                    <li key={item.id} role="presentation">
                      {first && <div className="cmdk__group">{groupTitle[item.group]}</div>}
                      <div
                        id={`cmdk-${item.id}`}
                        role="option"
                        aria-selected={index === safeActive}
                        data-index={index}
                        className={`cmdk__item${index === safeActive ? ' cmdk__item--on' : ''}`}
                        onMouseMove={() => index !== safeActive && setActive(index)}
                        onClick={() => choose(item)}
                      >
                        <span className={`cmdk__icon cmdk__icon--${item.group}`}>
                          <Icon size={16} aria-hidden />
                        </span>
                        <span className="cmdk__label">{item.label}</span>
                        {item.hint && <span className="cmdk__hint">{item.hint}</span>}
                        {index === safeActive && (
                          <span className="cmdk__enter" aria-hidden>
                            {item.group === 'pages' ? <ArrowRight size={14} /> : <CornerDownLeft size={14} />}
                          </span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>

              <div className="cmdk__foot">
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> {t('to move')}
                </span>
                <span>
                  <kbd>Enter</kbd> {t('to open')}
                </span>
                <span>
                  <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>
                  <kbd>K</kbd> {t('to toggle')}
                </span>
              </div>
            </div>
          </div>,
          // The glass header (backdrop-filter) would trap a fixed overlay inside its own box.
          document.body,
        )}
    </>
  )
}
