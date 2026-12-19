import { useEffect, useRef, useState, type ComponentType } from 'react'
import {
  BookOpen,
  Database,
  House,
  LibraryBig,
  Menu,
  ScanSearch,
  Tags,
  UserRound,
  Workflow,
  X,
} from 'lucide-react'
import { BrandLogo } from './BrandLogo'
import { UserMenu } from './UserMenu'
import { ChatLauncher } from './ChatLauncher'
import { CommandPalette, type PaletteRoute } from './CommandPalette'
import { NavLink, useLocation, useOutlet } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { fetchOps } from '../api/cv'
import { NewsletterForm } from './NewsletterForm'
import { LanguageToggle } from './LanguageToggle'
import { ShortcutsOverlay } from './ShortcutsOverlay'
import { useI18n } from '../i18n/context'
import { ThemeToggle } from './ThemeToggle'
import { WaveBackdrop } from './WaveBackdrop'
import { useAuth } from '../hooks/useAuth'
import type { AppLayoutOutlet } from '../types/layout'

// Loaded on demand so the chat bundle never delays first paint.

export function AppLayout() {
  const { bypass, session, accessToken, signOut } = useAuth()
  const location = useLocation()
  const [ops, setOps] = useState<AppLayoutOutlet['ops']>([])
  const [opsError, setOpsError] = useState<string | null>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const routeRef = useRef<HTMLDivElement | null>(null)
  const { t } = useI18n()

  const isLanding = location.pathname === '/'
  const isStudio =
    location.pathname.startsWith('/studio') || location.pathname.startsWith('/lab')
  // The Ctrl+K palette also needs the op list, but only once someone opens it.
  const [paletteWantsOps, setPaletteWantsOps] = useState(false)
  const needsOps = isStudio || location.pathname.startsWith('/reference') || paletteWantsOps

  useEffect(() => {
    if (!needsOps) return
    fetchOps(accessToken)
      .then(setOps)
      .catch((e: unknown) => setOpsError(e instanceof Error ? e.message : 'Failed to load ops'))
  }, [accessToken, needsOps])

  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'V-Rush — Visual computer vision workbench',
      '/studio': 'Studio — V-Rush',
      '/lab': 'Deep Lab — V-Rush',
      '/match': 'Matcher — V-Rush',
      '/datasets': 'Datasets — V-Rush',
      '/annotate': 'Annotate — V-Rush',
      '/reference': 'Reference — V-Rush',
      '/gallery': 'Recipe gallery — V-Rush',
      '/profile': 'Profile — V-Rush',
      '/signin': 'Sign in — V-Rush',
      '/auth/callback': 'Completing sign in — V-Rush',
    }
    document.title = titles[location.pathname] ?? 'Not found — V-Rush'

    const frame = window.requestAnimationFrame(() => {
      const heading = routeRef.current?.querySelector<HTMLElement>('h1')
      if (!heading) return
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [location.pathname])

  const outletCtx: AppLayoutOutlet = { ops, opsError, accessToken }
  // Capture the routed element per render: AnimatePresence keeps the *old* element while it exits, so the
  // outgoing page stays itself instead of rendering (and mounting) the incoming route inside the fading box.
  const outlet = useOutlet(outletCtx)

  const reduced = useReducedMotion()
  // Group all auth-callback / signin paths together so that internal sub-state
  // changes don't re-fire the page transition.
  // Keep /studio and /lab under one key so AnimatePresence does not remount the
  // pipeline workspace when switching Classical ↔ Deep (state must persist).
  const firstSeg = location.pathname.split('/')[1] || 'home'
  const transitionKey =
    firstSeg === 'studio' || firstSeg === 'lab' ? 'pipeline-workspace' : firstSeg

  const navItems: Array<{
    to: string
    label: string
    icon: ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>
    active?: boolean
  }> = [
    { to: '/', label: t('Home'), icon: House },
    { to: '/studio', label: t('Studio'), icon: Workflow, active: isStudio },
    { to: '/match', label: t('Matcher'), icon: ScanSearch },
    { to: '/datasets', label: t('Datasets'), icon: Database },
    { to: '/annotate', label: t('Annotate'), icon: Tags },
    { to: '/gallery', label: t('Gallery'), icon: LibraryBig },
    { to: '/reference', label: t('Reference'), icon: BookOpen },
  ]

  const navigation = (
    <nav className="app__nav" aria-label={t('Primary')}>
      {navItems.map(({ to, label, icon: Icon, active }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `app__nav-link${isActive || active ? ' app__nav-link--on' : ''}`
          }
          end={to === '/'}
          onClick={() => setMobileNavOpen(false)}
        >
          <Icon size={18} strokeWidth={1.8} aria-hidden />
          <span>{label}</span>
        </NavLink>
      ))}
      {!bypass && session && (
        <NavLink
          to="/profile"
          className={({ isActive }) => `app__nav-link${isActive ? ' app__nav-link--on' : ''}`}
          onClick={() => setMobileNavOpen(false)}
        >
          <UserRound size={18} strokeWidth={1.8} aria-hidden />
          <span>{t('Profile')}</span>
        </NavLink>
      )}
    </nav>
  )

  return (
    <div className={`app${isLanding ? ' app--landing' : ' app--workspace'}`}>
      <a className="skip-link visually-hidden" href="#main-content">
        {t('Skip to content')}
      </a>
      {isLanding && <WaveBackdrop />}

      <div className="app__shell">
        <header className="app__header">
          <div className="app__header-inner">
            <NavLink to="/" className="brand__link" end aria-label="V-Rush home">
              <span className="brand__mark brand__mark--logo" aria-hidden>
                <BrandLogo size={40} />
              </span>
              <span className="brand__title">V-Rush</span>
              {isLanding && <span className="brand__descriptor">Computer vision workbench</span>}
            </NavLink>

            {isLanding && <div className="app__landing-nav">{navigation}</div>}

            <div className="app__header-actions">
              {isStudio && ops.length > 0 && (
                <span className="app__capability-count">{t('{n} operations ready', { n: ops.length })}</span>
              )}
              <CommandPalette routes={navItems as PaletteRoute[]} ops={ops} onOpen={() => setPaletteWantsOps(true)} />
              {!isLanding && <ShortcutsOverlay />}
              <LanguageToggle />
              <ThemeToggle />
              {!bypass && session ? (
                <UserMenu
                  email={session.user.email ?? ''}
                  name={
                    (session.user.user_metadata?.full_name as string | undefined) ??
                    (session.user.user_metadata?.name as string | undefined) ??
                    null
                  }
                  avatarUrl={(session.user.user_metadata?.avatar_url as string | undefined) ?? null}
                  onSignOut={() => void signOut()}
                />
              ) : (
                !bypass && (
                  <NavLink to="/signin" className="btn btn--primary btn--sm app__signin">
                    {t('Sign in')}
                  </NavLink>
                )
              )}
              {(
                <button
                  type="button"
                  className="app__mobile-nav-toggle"
                  aria-expanded={mobileNavOpen}
                  aria-controls="workspace-navigation"
                  onClick={() => setMobileNavOpen((open) => !open)}
                >
                  {mobileNavOpen ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
                  <span className="visually-hidden">
                    {mobileNavOpen ? t('Close navigation') : t('Open navigation')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </header>

        <div className="app__body">
          {(
            <aside
              id="workspace-navigation"
              className={`app__rail${isLanding ? ' app__rail--landing' : ''}${mobileNavOpen ? ' app__rail--open' : ''}`}
            >
              <div className="app__rail-label">{t('Workspace')}</div>
              {navigation}
              <div className="app__rail-meta">
                <span
                  className={`app__health-dot${opsError ? ' app__health-dot--warn' : ''}`}
                  aria-hidden
                />
                <span>{opsError ? t('Capabilities unavailable') : t('Local workspace ready')}</span>
              </div>
            </aside>
          )}

          <div className="app__content">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                ref={routeRef}
                id="main-content"
                key={transitionKey}
                className="app__route"
                initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { duration: 0.28, ease: [0.16, 0.84, 0.32, 1] }
                }
              >
                {outlet}
              </motion.div>
            </AnimatePresence>

            <footer className="app__footer">
              <div className="app__footer-row">
                <span className="app__footer-brand">V-Rush</span>
                <span className="app__footer-rights">
                  © {new Date().getFullYear()} Mohamed ElBassat &amp; Rokayya Aly. All rights reserved.
                </span>
                <a className="app__footer-link" href="mailto:mohamed77bassat@gmail.com">
                  Contact: mohamed77bassat@gmail.com
                </a>
              </div>
              {isLanding && !bypass && (
                <div className="app__footer-newsletter">
                  <NewsletterForm />
                </div>
              )}
            </footer>
          </div>
        </div>
      </div>
      <ChatLauncher />
    </div>
  )
}
