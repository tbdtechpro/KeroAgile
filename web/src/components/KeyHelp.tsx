import { Fragment, useEffect, useRef } from 'react'
import { KEY_HELP } from '../lib/keys'

const muted = { color: 'var(--ka-muted)' }

/**
 * The key list `?` opens. Escape, `?` or a click outside closes it. While it
 * is open it keeps the focus (Tab stays on it) and hears Escape and `?` from
 * anywhere on the page.
 */
export default function KeyHelp({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    ref.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
      } else if (e.key === 'Tab') {
        // Nothing in the list takes focus: it stays on the list.
        e.preventDefault()
        ref.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Keys"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg max-h-full overflow-y-auto rounded border p-4 text-xs outline-none"
        style={{ background: 'var(--ka-panel)', borderColor: 'var(--ka-accent)', color: 'var(--ka-text)' }}
      >
        <p className="font-bold mb-2" style={{ color: 'var(--ka-accent-lt)' }}>Keys</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {KEY_HELP.map(k => (
            <Fragment key={k.keys}>
              <dt className="whitespace-nowrap font-mono" style={{ color: 'var(--ka-accent-lt)' }}>{k.keys}</dt>
              <dd>{k.does}</dd>
            </Fragment>
          ))}
        </dl>
        <p className="mt-3" style={muted}>
          Keys do nothing while you type in a box (esc leaves it). Ticket keys act on the selected ticket from any panel.
        </p>
      </div>
    </div>
  )
}
