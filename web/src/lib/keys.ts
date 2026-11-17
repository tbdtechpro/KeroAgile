import type { Status } from '../api/types'
import { STATUS_ORDER } from './board'

// The terminal UI's keys (internal/tui/app.go handleKey, board.go Update).

export type Panel = 'sidebar' | 'board' | 'detail'

/** The panels in Tab order, as in the terminal UI. */
export const PANELS: Panel[] = ['sidebar', 'board', 'detail']

export type Action =
  | 'next' | 'prev' | 'focusNext' | 'focusPrev' | 'open' | 'back'
  | 'new' | 'edit' | 'note' | 'moveNext' | 'movePrev' | 'delete'
  | 'sprintAdd' | 'sprintRemove' | 'copy' | 'refresh' | 'filter' | 'toggleDone' | 'help'

export type KeyLike = {
  key: string
  shiftKey: boolean
  target: EventTarget | null
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}

const KEY_MAP: Record<string, Action> = {
  j: 'next', ArrowDown: 'next',
  k: 'prev', ArrowUp: 'prev',
  Enter: 'open', Escape: 'back',
  n: 'new', e: 'edit', a: 'note',
  m: 'moveNext', M: 'movePrev',
  d: 'delete',
  s: 'sprintAdd', S: 'sprintRemove',
  c: 'copy', r: 'refresh', '/': 'filter', z: 'toggleDone', '?': 'help',
}

const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const PRESSABLE = 'button, a[href], summary, [role="button"]'

/** The target is a place to type: input, textarea, select or contenteditable. */
export function isTextField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(FIELD) !== null
}

/** The panel holding the target (`data-panel` on the panel's container), if any. */
export function panelOf(target: EventTarget | null): Panel | null {
  const el = target instanceof Element ? target.closest('[data-panel]') : null
  const p = el?.getAttribute('data-panel')
  return p === 'sidebar' || p === 'board' || p === 'detail' ? p : null
}

// Tab and Enter are taken over only on a panel container itself. From the
// page and from any control inside a panel, Tab moves focus as the browser
// does, so the header, the ticket's controls and every form stay in reach.
function onPanel(target: EventTarget | null): boolean {
  return target instanceof Element && target.hasAttribute('data-panel')
}

const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex]'

/** The first control inside `box` that Tab would reach, if any. */
export function firstControl(box: HTMLElement): HTMLElement | null {
  for (const el of box.querySelectorAll<HTMLElement>(TABBABLE)) {
    if (el !== box && el.tabIndex >= 0 && !el.hasAttribute('disabled')) return el
  }
  return null
}

/**
 * What a key press means on the board page, or null when it is not a board
 * key: typed in a field (except Escape, which leaves the field), held with
 * Ctrl, Cmd or Alt (browser shortcuts), Tab or Enter anywhere but on a panel
 * container (the browser's), or a key the focused panel handles itself (the
 * sidebar's list keys).
 */
export function keyAction(e: KeyLike, panel: Panel): Action | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  if (isTextField(e.target)) return e.key === 'Escape' ? 'back' : null
  if (e.key === 'Tab') return onPanel(e.target) ? (e.shiftKey ? 'focusPrev' : 'focusNext') : null
  // Enter goes into a panel from its container; on a button it presses it.
  if (e.key === 'Enter' && (!onPanel(e.target) || (e.target as Element).closest(PRESSABLE))) return null
  const action = KEY_MAP[e.key] ?? null
  if (panel === 'sidebar' && (action === 'next' || action === 'prev' || action === 'open')) return null
  return action
}

/** The next status in board order, stopping at Done (domain.Status.Next). */
export function nextStatus(s: Status): Status {
  const i = STATUS_ORDER.indexOf(s)
  return STATUS_ORDER[Math.min(i + 1, STATUS_ORDER.length - 1)]
}

/** The previous status in board order, stopping at Backlog (domain.Status.Prev). */
export function prevStatus(s: Status): Status {
  const i = STATUS_ORDER.indexOf(s)
  return STATUS_ORDER[Math.max(i - 1, 0)]
}

/** The key list `?` shows. */
export const KEY_HELP: { keys: string; does: string }[] = [
  { keys: 'j / ↓', does: 'next ticket (in the sidebar: next project or sprint)' },
  { keys: 'k / ↑', does: 'previous ticket (in the sidebar: previous project or sprint)' },
  { keys: 'tab / shift+tab', does: 'next / previous panel, from a panel (elsewhere Tab moves as usual)' },
  { keys: 'enter', does: 'go into the panel, to its first control (in the sidebar: the project’s sprints)' },
  { keys: 'esc', does: 'back out to the panel from a box or control; clear the filter; back to the projects' },
  { keys: 'n', does: 'new ticket (in the sprint list: new sprint)' },
  { keys: 'e', does: 'edit the ticket' },
  { keys: 'a', does: 'add a note' },
  { keys: 'm / M', does: 'move to the next / previous status' },
  { keys: 'd', does: 'delete the ticket (asks first; y deletes)' },
  { keys: 's / S', does: 'add to / take out of the chosen sprint' },
  { keys: 'c', does: 'copy the ticket ID' },
  { keys: 'r', does: 'refresh, showing all tickets (the chosen sprint is kept)' },
  { keys: '/', does: 'filter the board (ID, title, label)' },
  { keys: 'z', does: 'show / hide Done' },
  { keys: '?', does: 'this list' },
]
