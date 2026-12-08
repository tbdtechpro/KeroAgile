import type { Status, Task } from '../api/types'
import type { SprintFilter } from './projects'

// The board as one list grouped by status, as in the terminal UI.

// Done collapses (until expanded) only when it holds more than this many
// tickets, as in the terminal UI (internal/tui/board.go).
export const DONE_COLLAPSE_OVER = 3

export const STATUS_ORDER: Status[] = ['backlog', 'todo', 'in_progress', 'review', 'done']

export const STATUS_LABEL: Record<Status, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  in_progress: 'In Progress',
  review: 'Review',
  done: 'Done',
}

export type Section = { status: Status; label: string; total: number; rows: Task[]; collapsed: boolean }

export type GroupOptions = { doneExpanded: boolean; filter: string; sprint: SprintFilter; me: string | null }

function matchesText(t: Task, q: string): boolean {
  if (!q) return true
  return (
    t.id.toLowerCase().includes(q) ||
    t.title.toLowerCase().includes(q) ||
    (t.labels ?? []).some(l => l.toLowerCase().includes(q))
  )
}

function matchesSprint(t: Task, sprint: SprintFilter, me: string | null): boolean {
  switch (sprint.kind) {
    case 'all':
      return true
    case 'none':
      return t.sprint_id === null
    case 'mine':
      // Nobody signed in has no tickets; never fall back to the unassigned.
      return me !== null && t.assignee_id === me
    case 'sprint':
      return t.sprint_id === sprint.id
  }
}

/**
 * One section per status in TUI order, each holding the tickets that pass the
 * text filter (ID, title or a label, case-insensitive) and the sprint filter,
 * in the order given. Done with more than 3 such tickets is collapsed unless
 * expanded: it keeps its total and has no rows.
 */
export function groupTasks(tasks: Task[], opts: GroupOptions): Section[] {
  const q = opts.filter.trim().toLowerCase()
  const shown = tasks.filter(t => matchesText(t, q) && matchesSprint(t, opts.sprint, opts.me))
  return STATUS_ORDER.map(status => {
    const rows = shown.filter(t => t.status === status)
    const collapsed = status === 'done' && rows.length > DONE_COLLAPSE_OVER && !opts.doneExpanded
    return { status, label: STATUS_LABEL[status], total: rows.length, rows: collapsed ? [] : rows, collapsed }
  })
}

/** The line standing in for collapsed Done, in the terminal UI's words. */
export function collapsedLine(total: number): string {
  return `${total} ${total === 1 ? 'task' : 'tasks'}  ▸ collapsed  [z] expand`
}

/**
 * The options with whatever hides ticket `id` undone, so it is a row on the
 * board: a text filter it does not match is cleared, a sprint filter it is
 * outside goes back to all, and Done is expanded if it is collapsed there.
 * Returns `opts` itself when the ticket is already on show or not in `tasks`.
 */
export function revealOptions(tasks: Task[], id: string, opts: GroupOptions): GroupOptions {
  const t = tasks.find(x => x.id === id)
  if (!t) return opts
  let next = opts
  if (!matchesText(t, opts.filter.trim().toLowerCase())) next = { ...next, filter: '' }
  if (!matchesSprint(t, next.sprint, next.me)) next = { ...next, sprint: { kind: 'all' } }
  if (!visibleIds(groupTasks(tasks, next)).includes(id)) next = { ...next, doneExpanded: true }
  return next
}

/** The IDs of the rows on screen, top to bottom: the order `j`/`k` walk. */
export function visibleIds(sections: Section[]): string[] {
  return sections.flatMap(s => s.rows.map(r => r.id))
}

/**
 * Where the selection goes when a ticket leaves the list: the ticket now at
 * its position, else the one before it, else null. `previous` is the list as
 * it was; a ticket still on the list stays selected.
 */
export function neighbourOf(ids: string[], gone: string, previous: string[]): string | null {
  if (ids.includes(gone)) return gone
  const at = previous.indexOf(gone)
  if (at < 0 || ids.length === 0) return null
  return at < ids.length ? ids[at] : ids[ids.length - 1]
}
