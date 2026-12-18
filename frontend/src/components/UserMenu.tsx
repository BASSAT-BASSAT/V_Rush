import { LogOut, UserRound } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { NavLink } from 'react-router-dom'
import { useI18n } from '../i18n/context'

type Props = {
  email: string
  name?: string | null
  avatarUrl?: string | null
  onSignOut: () => void
}

function initialsFor(name: string | null | undefined, email: string): string {
  const source = (name ?? '').trim()
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean)
    const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)
    return letters.toUpperCase()
  }
  return (email.trim()[0] ?? '?').toUpperCase()
}

/** Avatar button with a dropdown: who is signed in, Profile, Sign out. */
export function UserMenu({ email, name, avatarUrl, onSignOut }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const initials = initialsFor(name, email)
  const showImage = Boolean(avatarUrl) && !imageFailed

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    // Move focus into the menu so keyboard users land on the first action.
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
    items[next]?.focus()
  }

  const avatar = (size: 'sm' | 'lg') => (
    <span className={`user-menu__avatar user-menu__avatar--${size}`} aria-hidden>
      {showImage ? (
        <img src={avatarUrl!} alt="" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
      ) : (
        initials
      )}
    </span>
  )

  return (
    <div className="user-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className={`user-menu__trigger${open ? ' user-menu__trigger--open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t('Account menu')}
        title={email}
        onClick={() => setOpen((v) => !v)}
      >
        {avatar('sm')}
        <span className="user-menu__status" aria-hidden />
      </button>

      {open && (
        <div className="user-menu__panel" id={menuId} role="menu" aria-label={t('Account menu')} onKeyDown={onMenuKey}>
          <div className="user-menu__head">
            {avatar('lg')}
            <div className="user-menu__who">
              <span className="user-menu__label">{t('Signed in as')}</span>
              {name && <strong className="user-menu__name">{name}</strong>}
              <span className="user-menu__email">{email}</span>
            </div>
          </div>
          <div className="user-menu__sep" role="separator" />
          <NavLink to="/profile" role="menuitem" className="user-menu__item" onClick={() => setOpen(false)}>
            <UserRound size={17} aria-hidden />
            <span>{t('Profile')}</span>
          </NavLink>
          <button
            type="button"
            role="menuitem"
            className="user-menu__item user-menu__item--danger"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
          >
            <LogOut size={17} aria-hidden />
            <span>{t('Sign out')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
