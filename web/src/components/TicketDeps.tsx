import type { Task, TaskSummary } from '../api/types'

const muted = { color: 'var(--ka-muted)' }

function short(title: string): string {
  return title.length > 48 ? title.slice(0, 45) + '…' : title
}

// A ticket ID is PROJECT-NNN: the project is everything before the last dash.
function projectOf(id: string): string {
  const i = id.lastIndexOf('-')
  return i > 0 ? id.slice(0, i) : ''
}

// A chip is a button (Tab reaches it, Enter opens the ticket), with the
// remove button beside it rather than inside it.
function Chip({
  t,
  own,
  mark,
  colours,
  onOpen,
  onRemove,
}: {
  t: TaskSummary
  own: string
  mark?: string
  colours: { background: string; color: string }
  onOpen: (projectId: string, id: string) => void
  onRemove?: () => void
}) {
  const projectId = t.project_id || projectOf(t.id) || own
  const cross = projectId !== own
  return (
    <span
      className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded max-w-full"
      style={cross ? { background: 'var(--ka-blue-bg)', color: 'var(--ka-blue)' } : colours}
    >
      <button
        type="button"
        onClick={() => onOpen(projectId, t.id)}
        title={t.title || t.id}
        className="inline-flex items-center gap-1 min-w-0 text-left"
      >
        {(cross || mark) && <span aria-hidden>{cross ? '↗' : mark}</span>}
        <span className="shrink-0">{t.id}</span>{' '}
        {t.title && <span className="opacity-75 truncate">{short(t.title)}</span>}
        {cross && (
          <span className="px-1 rounded" style={{ background: 'rgba(255,255,255,0.1)', fontSize: '0.65rem' }}>
            {projectId}
          </span>
        )}
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove blocker ${t.id}`}
          onClick={onRemove}
          className="ml-1 opacity-50 hover:opacity-100"
        >
          ×
        </button>
      )}
    </span>
  )
}

/**
 * A ticket's place in the blocker graph: the tickets it waits for and the
 * ones waiting for it. Clicking one opens it. The full ticket carries titles
 * (blocker_details / blocking_details); a list copy only has the IDs.
 */
export default function TicketDeps({
  task,
  onOpen,
  onRemoveBlocker,
}: {
  task: Task
  onOpen: (projectId: string, id: string) => void
  onRemoveBlocker: (blockerId: string) => void
}) {
  const asSummary = (id: string): TaskSummary => ({ id, title: '', project_id: '', status: 'todo' })
  const blockers = task.blocker_details?.length ? task.blocker_details : (task.blockers ?? []).map(asSummary)
  const blocking = task.blocking_details?.length ? task.blocking_details : (task.blocking ?? []).map(asSummary)
  if (blockers.length === 0 && blocking.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      {blockers.length > 0 && (
        <div>
          <p className="text-xs mb-1" style={muted}>Blocked by</p>
          <div className="flex flex-wrap gap-1">
            {blockers.map(b => (
              <Chip
                key={b.id}
                t={b}
                own={task.project_id}
                colours={{ background: 'var(--ka-red-bg)', color: 'var(--ka-red)' }}
                onOpen={onOpen}
                onRemove={() => onRemoveBlocker(b.id)}
              />
            ))}
          </div>
        </div>
      )}
      {blocking.length > 0 && (
        <div>
          <p className="text-xs mb-1" style={muted}>Blocking</p>
          <div className="flex flex-wrap gap-1">
            {blocking.map(b => (
              <Chip
                key={b.id}
                t={b}
                own={task.project_id}
                mark="►"
                colours={{ background: 'var(--ka-teal-bg)', color: 'var(--ka-teal)' }}
                onOpen={onOpen}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
