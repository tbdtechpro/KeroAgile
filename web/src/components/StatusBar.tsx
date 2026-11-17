import type { ReactNode } from 'react'
import type { Toast } from '../hooks/useToast'

// The terminal UI's key hint line, with the web's extra keys (a, c, s, ?).
const HINT = '[n]ew  [e]dit  [m]ove  [a]note  [d]del  [c]opy  [s]print  [/]filter  [z]done  [tab]focus  [r]refresh  [?]keys'

const COLOUR: Record<Toast['type'], string> = {
  success: 'var(--ka-green)',
  error: 'var(--ka-red)',
  info: 'var(--ka-accent-lt)',
}

/**
 * The bottom line: key hints on the left, the latest transient message
 * (saved, error, copied) on the right; click a message to dismiss it.
 * `children` go between the two (the sync state). A `prompt` (the delete
 * question) takes the hints' place until it is answered, as in the TUI.
 */
export default function StatusBar({
  message,
  onDismiss,
  prompt,
  children,
}: {
  message: Toast | null
  onDismiss: (id: string) => void
  prompt?: string | null
  children?: ReactNode
}) {
  return (
    <footer
      data-testid="status-bar"
      className="flex items-center gap-3 px-3 py-1 min-h-7 shrink-0 text-xs border-t min-w-0"
      style={{ borderColor: 'var(--ka-surface)', background: 'var(--ka-panel)' }}
    >
      {prompt ? (
        <span role="alert" className="truncate min-w-0 flex-1 font-bold" style={{ color: 'var(--ka-orange)' }}>
          <span aria-hidden>⚠ </span>{prompt}
        </span>
      ) : (
        <span className="truncate min-w-0 flex-1 whitespace-pre" style={{ color: 'var(--ka-muted)' }}>{HINT}</span>
      )}
      {children}
      <div role="status" aria-live="polite" className="min-w-0 max-w-[50%] shrink-0">
        {message && (
          <button
            type="button"
            onClick={() => onDismiss(message.id)}
            title="Dismiss"
            className="truncate max-w-full text-left"
            style={{ color: COLOUR[message.type] }}
          >
            {message.message}
          </button>
        )}
      </div>
    </footer>
  )
}
