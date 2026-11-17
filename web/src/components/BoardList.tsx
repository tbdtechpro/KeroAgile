import { useEffect, useRef, type ReactNode } from 'react'
import type { Priority, Status, Task } from '../api/types'
import { collapsedLine, DONE_COLLAPSE_OVER, type Section } from '../lib/board'
import { tint } from '../lib/colour'
import { LoadError } from './ErrorBoundary'

// Section colours as in the terminal UI (and the sidebar's BOARD counts).
const STATUS_COLOUR: Record<Status, string> = {
  backlog: 'var(--ka-yellow)',
  todo: 'var(--ka-orange)',
  in_progress: 'var(--ka-green)',
  review: 'var(--ka-accent-lt)',
  done: 'var(--ka-muted)',
}

const PRIORITY_COLOUR: Record<Priority, string> = {
  low: 'var(--ka-muted)',
  medium: 'var(--ka-yellow)',
  high: 'var(--ka-orange)',
  critical: 'var(--ka-red)',
}

const muted = { color: 'var(--ka-muted)' }

function Row({ task, selected, onClick, rowRef }: {
  task: Task
  selected: boolean
  onClick: () => void
  rowRef?: React.Ref<HTMLButtonElement>
}) {
  const blocked = (task.blockers ?? []).length > 0
  return (
    <button
      ref={rowRef}
      type="button"
      tabIndex={-1}
      data-testid="board-row"
      data-id={task.id}
      aria-current={selected ? 'true' : undefined}
      onClick={onClick}
      className="w-full flex items-center gap-2 px-1 py-0.5 rounded text-left min-w-0"
      style={{
        background: selected ? tint('var(--ka-accent)', 25) : 'transparent',
        color: selected ? 'var(--ka-accent-lt)' : 'var(--ka-text)',
      }}
    >
      <span className="w-3 shrink-0">{selected ? '▶' : ''}</span>
      <span className="w-3 shrink-0" style={{ color: 'var(--ka-red)' }}>{blocked ? '⚠' : ''}</span>
      <span className="shrink-0" style={muted}>{task.id}</span>
      <span className="truncate min-w-0 flex-1" title={task.title}>{task.title}</span>
      <span className="shrink-0" title={`${task.priority} priority`} style={{ color: PRIORITY_COLOUR[task.priority] }}>●</span>
      {task.assignee_id && (
        <span className="shrink-0 max-w-[30%] truncate" style={{ color: 'var(--ka-accent-lt)' }}>@{task.assignee_id}</span>
      )}
    </button>
  )
}

/**
 * The board as one list grouped by status, as in the terminal UI. Rows are
 * clicked to select; the selected row is highlighted and kept in view.
 */
export default function BoardList({
  sections,
  selectedId,
  onSelect,
  onToggleDone,
  filter,
  onFilter,
  onNew,
  scope,
  focused,
  loading,
  loaded,
  error,
  onRetry,
  banner,
}: {
  sections: Section[]
  selectedId: string | null
  onSelect: (id: string) => void
  onToggleDone: () => void
  filter: string
  onFilter: (q: string) => void
  onNew: () => void
  scope: string
  focused: boolean
  loading: boolean
  /** The tickets have loaded at least once (an error then is a failed refresh). */
  loaded: boolean
  error: unknown
  onRetry: () => void
  banner?: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)
  const selectedShown = sections.some(s => s.rows.some(r => r.id === selectedId))

  useEffect(() => {
    if (selectedShown) selectedRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId, selectedShown])

  function select(id: string) {
    onSelect(id)
    boxRef.current?.focus({ preventScroll: true })
  }

  let body: ReactNode
  if (error && !loaded) {
    body = <LoadError title="Could not load the tickets." error={error} onRetry={onRetry} />
  } else if (loading) {
    body = <p className="p-2" style={muted}>Loading tickets…</p>
  } else {
    body = sections.map(s => {
      const colour = STATUS_COLOUR[s.status]
      // Done can fold away only when it is long enough to collapse.
      const isDone = s.status === 'done' && s.total > DONE_COLLAPSE_OVER
      return (
        <div key={s.status} className="mb-2" data-status={s.status}>
          {isDone ? (
            <button
              type="button"
              tabIndex={-1}
              data-testid="section-heading"
              onClick={onToggleDone}
              title={s.collapsed ? 'Show Done' : 'Hide Done'}
              className="font-bold text-left"
              style={{ color: colour }}
            >
              ◆ {s.label}  ({s.total})
            </button>
          ) : (
            <p data-testid="section-heading" className="font-bold" style={{ color: colour }}>
              ◆ {s.label}  ({s.total})
            </p>
          )}
          {s.collapsed ? (
            s.total > 0 && (
              <button type="button" tabIndex={-1} onClick={onToggleDone} className="pl-4 text-left whitespace-pre" style={muted}>
                {collapsedLine(s.total)}
              </button>
            )
          ) : (
            s.rows.map(t => (
              <Row
                key={t.id}
                task={t}
                selected={t.id === selectedId}
                onClick={() => select(t.id)}
                rowRef={t.id === selectedId ? selectedRef : undefined}
              />
            ))
          )}
        </div>
      )
    })
  }

  return (
    <div
      ref={boxRef}
      data-testid="board-list"
      data-panel="board"
      tabIndex={0}
      className="flex flex-col h-full min-h-0 rounded border text-xs outline-none"
      style={{
        background: 'var(--ka-panel)',
        borderColor: focused ? 'var(--ka-accent)' : tint('var(--ka-muted)', 40),
      }}
    >
      <div className="flex items-center gap-2 p-2 shrink-0">
        <input
          id="board-filter"
          value={filter}
          onChange={e => onFilter(e.target.value)}
          onKeyDown={e => {
            // As in the terminal UI, Enter accepts the filter: the text stays
            // and the keys go back to the board.
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              boxRef.current?.focus({ preventScroll: true })
            }
          }}
          placeholder="/ filter"
          aria-label="Filter tickets"
          className="flex-1 min-w-0 px-2 py-1 rounded border outline-none"
          style={{ background: 'var(--ka-inset)', borderColor: tint('var(--ka-muted)', 40), color: 'var(--ka-text)' }}
        />
        <button
          type="button"
          onClick={onNew}
          className="shrink-0 px-2 py-1 rounded opacity-80 hover:opacity-100"
          style={{ color: 'var(--ka-accent-lt)', background: 'var(--ka-surface)' }}
        >
          + New
        </button>
      </div>
      <p className="px-2 pb-1 truncate shrink-0" style={muted}>{scope}</p>
      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
        {banner && <div className="mb-2">{banner}</div>}
        {/* A failed refresh keeps the last copy on show, under the error. */}
        {error != null && loaded && (
          <LoadError title="Could not refresh the tickets; showing the last copy." error={error} onRetry={onRetry} />
        )}
        {body}
      </div>
    </div>
  )
}
