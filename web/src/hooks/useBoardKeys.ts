import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Task } from '../api/types'
import { keys, useDeleteTask, useMoveTask, useUpdateTask } from '../api/queries'
import { firstControl, isTextField, keyAction, nextStatus, panelOf, prevStatus, PANELS, type Action, type Panel } from '../lib/keys'
import { copyMessage, copyText } from '../lib/copy'

type ToastType = 'success' | 'error' | 'info'

export type BoardKeysInput = {
  /** False while a form is open: the form owns the keys. */
  enabled: boolean
  /** Holds the panels, each marked `data-panel`. */
  root: RefObject<HTMLElement | null>
  /** The panel last focused, for keys that arrive from the page itself. */
  focus: Panel
  /** The rows on the board, top to bottom. */
  ids: string[]
  selected: Task | null
  /** The sprint `s` adds to (the one chosen in the sidebar). */
  sprint: { id: number; name: string } | null
  filter: string
  /**
   * Set when the board moved the selection by itself (the ticket changed
   * elsewhere): ticket keys then do nothing until the user moves (j/k).
   */
  notice?: string | null
  /** The user moved: the selection is theirs again. */
  confirm?: () => void
  select: (id: string) => void
  newTicket: () => void
  edit: (task: Task) => void
  toggleDone: () => void
  setFilter: (q: string) => void
  /** Reload, showing all tickets; the chosen sprint is kept. */
  refresh: () => void
  toast: (msg: string, type: ToastType) => void
}

// Keys pressed on their own while the delete question is up; they neither
// answer nor cancel it (Shift is held for "Y").
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph'])

// Keys that act on the selected ticket.
const TICKET_ACTIONS = new Set<Action>(['edit', 'note', 'moveNext', 'movePrev', 'delete', 'sprintAdd', 'sprintRemove', 'copy'])

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * The terminal UI's keys on the board page: one window-level handler. A
 * panel that handles a key itself (the sidebar's list keys) calls
 * preventDefault and the key goes no further. Keys typed in a field, or held
 * with Ctrl, Cmd or Alt, are not board keys, and nothing here runs while a
 * form or dialog is open.
 *
 * `d` asks in the status bar (`prompt`); the next key answers: `y` deletes,
 * anything else cancels.
 */
export function useBoardKeys(b: BoardKeysInput): { prompt: string | null; help: boolean; closeHelp: () => void } {
  const qc = useQueryClient()
  const moveTask = useMoveTask()
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const [pending, setPending] = useState<{ id: string; title: string } | null>(null)
  const [help, setHelp] = useState(false)
  // The question belongs to its ticket: choosing another drops it for good.
  if (pending && pending.id !== b.selected?.id) setPending(null)
  const asking = pending && pending.id === b.selected?.id ? pending : null

  function panelBox(p: Panel): HTMLElement | null {
    return b.root.current?.querySelector<HTMLElement>(`[data-panel="${p}"]`) ?? null
  }
  const focusPanel = (p: Panel) => panelBox(p)?.focus()

  function remove(id: string) {
    deleteTask.mutate(id, {
      onSuccess: () => b.toast(`Deleted ${id}`, 'success'),
      onError: e => b.toast(`Could not delete ${id}: ${message(e)}`, 'error'),
    })
  }

  function setSprint(id: string, sprintId: number | null, done: string) {
    updateTask.mutate(
      { id, input: { sprint_id: sprintId } },
      {
        onSuccess: () => b.toast(done, 'success'),
        onError: e => b.toast(`Could not change the sprint of ${id}: ${message(e)}`, 'error'),
      },
    )
  }

  // Carries out a key; true when it did something (the key is then used up).
  function run(action: Action, panel: Panel, target: EventTarget | null): boolean {
    const sel = b.selected
    switch (action) {
      case 'next':
      case 'prev': {
        b.confirm?.()
        if (panel === 'detail') {
          panelBox('detail')?.querySelector<HTMLElement>('[data-scroll]')?.scrollBy?.({ top: action === 'next' ? 48 : -48 })
          return true
        }
        if (b.ids.length === 0) return true
        const at = sel ? b.ids.indexOf(sel.id) : -1
        const to = action === 'next' ? Math.min(at + 1, b.ids.length - 1) : Math.max(at - 1, 0)
        if (b.ids[to] !== sel?.id) b.select(b.ids[to])
        return true
      }
      case 'focusNext':
      case 'focusPrev': {
        const step = action === 'focusNext' ? 1 : PANELS.length - 1
        focusPanel(PANELS[(PANELS.indexOf(panel) + step) % PANELS.length])
        return true
      }
      case 'open': {
        // Only from the container itself (keyAction): into its first control.
        const box = panelBox(panel)
        const first = box && firstControl(box)
        first?.focus()
        return !!first
      }
      case 'back': {
        if (isTextField(target)) {
          ;(target as HTMLElement).blur()
          focusPanel(panelOf(target) ?? b.focus)
          return true
        }
        // From a control inside the board or the ticket, back out to the panel.
        const inside = target instanceof HTMLElement && !target.hasAttribute('data-panel') ? panelOf(target) : null
        if (inside === 'board' || inside === 'detail') { focusPanel(inside); return true }
        // As in the terminal UI, esc on the board clears a filter left in place.
        if (panel === 'board' && b.filter) { b.setFilter(''); return true }
        if (panel === 'detail') { focusPanel('board'); return true }
        return false
      }
      case 'new':
        b.newTicket()
        return true
      case 'filter': {
        const box = b.root.current?.querySelector<HTMLElement>('#board-filter')
        box?.focus()
        return !!box
      }
      case 'toggleDone':
        b.toggleDone()
        return true
      case 'refresh':
        b.refresh()
        return true
      case 'help':
        setHelp(true)
        return true
    }
    // The rest act on the selected ticket, from any panel.
    if (!sel) return false
    if (b.notice && TICKET_ACTIONS.has(action)) {
      b.toast(`Now showing ${sel.id}: press j or k, or click a row, before acting on it`, 'info')
      return true
    }
    switch (action) {
      case 'edit':
        // The full copy (with blocker titles) when it has been read.
        b.edit(qc.getQueryData<Task>(keys.task(sel.id)) ?? sel)
        return true
      case 'note': {
        const box = document.getElementById('note-box')
        box?.focus()
        return !!box
      }
      case 'moveNext':
      case 'movePrev': {
        const to = action === 'moveNext' ? nextStatus(sel.status) : prevStatus(sel.status)
        if (to !== sel.status) {
          moveTask.mutate({ id: sel.id, status: to }, { onError: e => b.toast(`Could not move ${sel.id}: ${message(e)}`, 'error') })
        }
        return true
      }
      case 'delete':
        setPending({ id: sel.id, title: sel.title })
        return true
      case 'sprintAdd':
        if (!b.sprint) b.toast('choose a sprint first (enter on a project)', 'info')
        else if (sel.sprint_id === b.sprint.id) b.toast(`${sel.id} is already in ${b.sprint.name}`, 'info')
        else setSprint(sel.id, b.sprint.id, `Added ${sel.id} to ${b.sprint.name}`)
        return true
      case 'sprintRemove':
        if (sel.sprint_id == null) b.toast(`${sel.id} is in no sprint`, 'info')
        else setSprint(sel.id, null, `Took ${sel.id} out of its sprint`)
        return true
      case 'copy': {
        const id = sel.id
        void copyText(id).then(r => b.toast(...copyMessage(id, r)))
        return true
      }
    }
    return false
  }

  // The delete question hears the next key first (in the capture phase,
  // before any panel's own keys): it answers or cancels whatever the key is.
  const onAnswer = useEffectEvent((e: KeyboardEvent) => {
    if (!asking || MODIFIERS.has(e.key)) return
    setPending(null)
    const typing = isTextField(e.target)
    const chord = e.ctrlKey || e.metaKey || e.altKey
    if (!typing && !chord && (e.key === 'y' || e.key === 'Y')) remove(asking.id)
    else b.toast('delete cancelled', 'info')
    // As in the terminal UI the answer is used up, unless it was typed in a
    // field or is a browser shortcut.
    if (!typing && !chord) {
      e.preventDefault()
      e.stopPropagation()
    }
  })

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !b.enabled) return
    // A form or dialog (the edit form, the key list, the sign-in overlay) owns the keys.
    if (document.querySelector('[aria-modal="true"]')) return

    const panel = panelOf(e.target) ?? b.focus
    const action = keyAction(e, panel)
    if (action && run(action, panel, e.target)) e.preventDefault()
  })

  useEffect(() => {
    const answer = (e: KeyboardEvent) => onAnswer(e)
    const listener = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', answer, true)
    window.addEventListener('keydown', listener)
    return () => {
      window.removeEventListener('keydown', answer, true)
      window.removeEventListener('keydown', listener)
    }
  }, [])

  return {
    prompt: asking ? `Delete ${asking.id} '${asking.title}'? y/n` : null,
    help,
    closeHelp: () => {
      setHelp(false)
      focusPanel(b.focus)
    },
  }
}
