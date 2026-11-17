import { useState } from 'react'
import { tint } from '../lib/colour'
import { STATUS_LABEL, STATUS_ORDER } from '../lib/board'
import { copyMessage, copyText } from '../lib/copy'
import type { Status, Task } from '../api/types'
import { useDeleteTask, useMoveTask, useRemoveBlocker, useSprints, useTask } from '../api/queries'
import TicketDeps from './TicketDeps'
import TicketRecords from './TicketRecords'
import Markdown from './Markdown'

type ToastType = 'success' | 'error' | 'info'

const PRIORITY_COLORS: Record<string, string> = {
  low: 'var(--ka-muted)',
  medium: 'var(--ka-yellow)',
  high: 'var(--ka-orange)',
  critical: 'var(--ka-red)',
}

const STATUS_COLORS: Record<string, string> = {
  backlog: 'var(--ka-yellow)',
  todo: 'var(--ka-orange)',
  in_progress: 'var(--ka-green)',
  review: 'var(--ka-accent-lt)',
  done: 'var(--ka-muted)',
}

const muted = { color: 'var(--ka-muted)' }
const border = { borderColor: '#1e293b' }

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

const Dot = () => <span aria-hidden style={muted}>·</span>

/**
 * The selected ticket in full, filling the page's detail panel. Shows the
 * list's copy at once and the ticket as read in full (notes, links, files,
 * blocker titles) once it arrives.
 */
export default function TaskDetail({
  task: listed,
  away,
  onDraft,
  onClose,
  onEdit,
  onToast,
  onOpenTicket,
}: {
  task: Task
  /** Why this ticket, kept on show while being written in, is not on the board. */
  away?: string | null
  /** The note box holds unsent text (true) or not. */
  onDraft?: (taskId: string, has: boolean) => void
  onClose: () => void
  /** Open the edit form on the ticket as shown (the full copy once loaded). */
  onEdit: (task: Task) => void
  onToast: (msg: string, type: ToastType) => void
  /** Show another ticket (a blocker or a ticket this one blocks). */
  onOpenTicket?: (projectId: string, taskId: string) => void
}) {
  const { data: full } = useTask(listed.id)
  const task = full && full.id === listed.id ? full : listed
  const { data: sprints = [] } = useSprints(task.project_id)
  const deleteTask = useDeleteTask()
  const moveTask = useMoveTask()
  const removeBlocker = useRemoveBlocker()
  // The ticket the delete button is armed for: choosing another disarms it.
  const [armedFor, setArmedFor] = useState<string | null>(null)
  const armed = armedFor === task.id

  const sprintName =
    task.sprint_id != null ? sprints.find(s => s.sprint.id === task.sprint_id)?.sprint.name ?? `sprint ${task.sprint_id}` : null

  function openTicket(projectId: string, id: string) {
    if (onOpenTicket) onOpenTicket(projectId, id)
    else onClose()
  }

  // The same copy as the c key: the clipboard, or the ID selected for Ctrl+C.
  function copyId() {
    const id = task.id
    void copyText(id).then(r => onToast(...copyMessage(id, r)))
  }

  function move(status: Status) {
    const id = task.id
    moveTask.mutate(
      { id, status },
      { onError: e => onToast(`Could not move ${id}: ${message(e)}`, 'error') },
    )
  }

  async function handleDelete() {
    const id = task.id
    if (!armed) {
      setArmedFor(id)
      return
    }
    try {
      // The ticket leaves the board and the page selects its neighbour.
      await deleteTask.mutateAsync(id)
      onToast(`Deleted ${id}`, 'success')
    } catch (e) {
      onToast(`Could not delete ${id}: ${message(e)}`, 'error')
      setArmedFor(null)
    }
  }

  return (
    <div data-scroll className="flex flex-col h-full w-full overflow-y-auto" style={{ background: 'var(--ka-bg)' }}>
      {/* Top line: what the ticket is and where it stands */}
      <div className="flex items-start gap-3 px-4 py-3 border-b shrink-0" style={border}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs flex-1 min-w-0">
          <span className="font-bold" style={{ color: 'var(--ka-text)' }}>{task.id}</span>
          <button
            type="button"
            onClick={copyId}
            aria-label={`Copy ${task.id}`}
            title="Copy the ID"
            className="px-1 rounded border opacity-70 hover:opacity-100"
            style={{ ...border, color: 'var(--ka-muted)' }}
          >
            copy
          </button>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden style={{ color: STATUS_COLORS[task.status] }}>●</span>
            <select
              aria-label="Status"
              value={task.status}
              onChange={e => {
                move(e.target.value as Status)
                // Picked: back to the panel, so the next key is a board key
                // and not the select's type-ahead.
                const panel = e.target.closest<HTMLElement>('[data-panel]')
                e.target.blur()
                panel?.focus()
              }}
              className="rounded px-1 py-0.5 border text-xs"
              style={{ background: tint(STATUS_COLORS[task.status], 13), borderColor: 'transparent', color: STATUS_COLORS[task.status] }}
            >
              {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </span>
          <Dot />
          <span style={{ color: PRIORITY_COLORS[task.priority] }}>{task.priority}</span>
          {task.points != null && (<><Dot /><span style={muted}>{task.points}pt</span></>)}
          {task.assignee_id && (<><Dot /><span style={{ color: 'var(--ka-accent-lt)' }}>@{task.assignee_id}</span></>)}
          {sprintName && (<><Dot /><span style={muted}>{sprintName}</span></>)}
          {task.branch && (<><Dot /><code style={{ color: 'var(--ka-green)' }}>{task.branch}</code></>)}
          {task.pr_number != null && (
            <><Dot /><span style={{ color: 'var(--ka-accent-lt)' }}>PR #{task.pr_number} {task.pr_merged ? '(merged)' : '(open)'}</span></>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onEdit(task)}
            className="text-xs px-2 py-1 rounded"
            style={{ background: 'var(--ka-accent)', color: 'white' }}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-xs opacity-50 hover:opacity-100 transition-opacity"
            style={{ color: 'var(--ka-text)' }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-4 flex flex-col gap-4 flex-1">
        {away && (
          <p role="status" className="text-xs rounded border px-2 py-1" style={{ borderColor: 'var(--ka-orange)', color: 'var(--ka-orange)' }}>
            {away}
          </p>
        )}
        <div>
          {task.blockers && task.blockers.length > 0 && (
            <span className="text-sm mr-1" style={{ color: 'var(--ka-red)' }}>⚠</span>
          )}
          <h3 className="text-base font-medium leading-snug inline break-words" style={{ color: 'var(--ka-text)' }}>
            {task.title}
          </h3>
        </div>

        {task.labels && task.labels.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {task.labels.map(l => (
              <span key={l} className="text-xs px-2 py-0.5 rounded" style={{ background: '#1e1b4b', color: 'var(--ka-accent-lt)' }}>
                {l}
              </span>
            ))}
          </div>
        )}

        {task.description && (
          <div>
            <p className="text-xs mb-1" style={muted}>Description</p>
            <Markdown text={task.description} />
          </div>
        )}

        <TicketDeps
          task={task}
          onOpen={openTicket}
          onRemoveBlocker={blockerId =>
            removeBlocker.mutate(
              { taskId: task.id, blockerId },
              { onError: e => onToast(`Could not remove the blocker: ${message(e)}`, 'error') },
            )
          }
        />

        <TicketRecords task={task} onToast={onToast} onDraft={onDraft} />

        <p className="text-xs" style={muted}>Updated {new Date(task.updated_at).toLocaleString()}</p>
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t shrink-0" style={border}>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleteTask.isPending}
          className="w-full text-xs py-1.5 rounded border transition-colors"
          style={{ borderColor: armed ? 'var(--ka-red)' : '#1e293b', color: armed ? 'var(--ka-red)' : 'var(--ka-muted)' }}
        >
          {deleteTask.isPending ? 'Deleting…' : armed ? `Confirm delete ${task.id}` : 'Delete task'}
        </button>
      </div>
    </div>
  )
}
