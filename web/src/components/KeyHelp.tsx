import { Fragment, useEffect, useRef } from 'react'
import { KEY_HELP } from '../lib/keys'

const muted = { color: 'var(--ka-muted)' }

/** The key list `?` opens. Escape, `?` or a click outside closes it. */
export default function KeyHelp({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus() }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Keys"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); onClose() }
        }}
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
