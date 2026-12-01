export type CopyResult = 'copied' | 'selected'

const FIELD_ID = 'ka-copy-field'

/**
 * Copies `text` to the clipboard when the browser allows it. A page served
 * over plain http from another machine has no clipboard API (it needs a
 * secure context), so the text is then put in a read-only field, focused and
 * selected, for the user to copy with Ctrl+C; once copied, focus goes back
 * where it was and the field goes with it.
 */
export async function copyText(text: string): Promise<CopyResult> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
  if (clipboard?.writeText && window.isSecureContext !== false) {
    try {
      await clipboard.writeText(text)
      return 'copied'
    } catch {
      // Refused (permissions): select it instead.
    }
  }
  selectInField(text)
  return 'selected'
}

function selectInField(text: string) {
  document.getElementById(FIELD_ID)?.remove()
  const before = document.activeElement
  const field = document.createElement('input')
  field.id = FIELD_ID
  field.readOnly = true
  field.value = text
  field.setAttribute('aria-label', 'Press Ctrl+C to copy')
  Object.assign(field.style, {
    position: 'fixed',
    right: '16px',
    bottom: '40px',
    zIndex: '60',
    width: `${text.length + 4}ch`,
    padding: '4px 8px',
    borderRadius: '4px',
    border: '1px solid var(--ka-accent)',
    background: 'var(--ka-panel)',
    color: 'var(--ka-text)',
    font: 'inherit',
    fontSize: '12px',
  })
  field.addEventListener('blur', () => field.remove())
  // Once copied, give focus back (the panel's keys work again); the browser
  // has finished copying by the time the timer runs.
  field.addEventListener('copy', () => setTimeout(() => {
    if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus()
    else field.blur()
  }))
  document.body.appendChild(field)
  field.focus()
  field.select()
}

/** The status-bar message for a copy, and its kind. */
export function copyMessage(text: string, result: CopyResult): [string, 'success' | 'info'] {
  return result === 'copied' ? [`Copied ${text}`, 'success'] : [`Selected ${text} — press Ctrl+C`, 'info']
}
