import { useEffect, useRef, useState } from 'react'
import { Keyboard, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useI18n } from '../i18n/context'
import { isEditableTarget } from '../lib/keyboard'

interface Group {
  title: string
  match: (path: string) => boolean
  keys: Array<[string, string]>
}

const GROUPS: Group[] = [
  {
    title: 'Everywhere',
    match: () => true,
    keys: [
      ['?', 'Show or hide this list'],
      ['Esc', 'Close dialogs'],
    ],
  },
  {
    title: 'Studio / Lab',
    match: (p) => p.startsWith('/studio') || p.startsWith('/lab'),
    keys: [
      ['Ctrl Enter', 'Run pipeline'],
      ['Ctrl Z', 'Undo pipeline edit'],
      ['Ctrl Shift Z / Ctrl Y', 'Redo'],
      ['Alt L', 'Toggle live preview'],
      ['Alt S', 'Copy share link'],
    ],
  },
  {
    title: 'Annotate',
    match: (p) => p.startsWith('/annotate'),
    keys: [
      ['← / →', 'Previous / next frame'],
      ['N', 'New identity'],
      ['1–9, 0', 'Assign identity to the selected box'],
      ['[ / ]', 'Cycle identities'],
      ['Del', 'Delete selected box or mask'],
      ['Esc', 'Deselect'],
      ['Enter', 'Finish polygon'],
      ['Ctrl Z / Ctrl Y', 'Undo / redo'],
    ],
  },
]

/** Press “?” anywhere for the shortcuts that apply to the current page. */
export function ShortcutsOverlay() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableTarget(e.target)) {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  const groups = GROUPS.filter((g) => g.match(pathname))

  return (
    <>
      <button type="button" className="shortcut-btn" onClick={() => setOpen(true)} aria-label={t('Keyboard shortcuts')} title={t('Keyboard shortcuts (?)')}>
        <Keyboard size={16} aria-hidden />
      </button>
      <dialog ref={dialogRef} className="shortcuts-dialog" onClose={() => setOpen(false)} aria-labelledby="shortcuts-title">
        <div className="shortcuts-dialog__head">
          <h2 id="shortcuts-title">{t('Keyboard shortcuts')}</h2>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label={t('Close')}>
            <X size={16} aria-hidden />
          </button>
        </div>
        {groups.map((g) => (
          <section key={g.title}>
            <h3>{t(g.title)}</h3>
            <dl>
              {g.keys.map(([k, d]) => (
                <div key={k}>
                  <dt>{k.split(' / ').map((combo, i) => (
                    <span key={combo}>
                      {i > 0 && ' / '}
                      {combo.split(' ').map((part) => <kbd key={part}>{part}</kbd>)}
                    </span>
                  ))}</dt>
                  <dd>{t(d)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </dialog>
    </>
  )
}
