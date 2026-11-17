import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Priority, Status, Task, TaskSummary } from '../api/types'
import type { CreateTaskInput } from '../api/types'
import { keys, useCreateTask, useUpdateTask, useUsers, useSprints, useAddBlocker, useRemoveBlocker } from '../api/queries'
import { api } from '../api/client'
import { ConflictError, UnauthorizedError } from '../api/errors'
import { onSignedIn } from '../api/session'
import { buildTaskPatch, FORM_FIELDS, rebaseForm, sameValue, type TaskFormValues } from '../api/patch'
import { STATUS_LABEL, STATUS_ORDER } from '../lib/board'
import { FIELD_NAME, formBase, readForm, toFormText, toFormValues, type FormBase, type FormText } from '../lib/taskForm'

const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical']

const fieldStyle = {
  background: '#0f172a',
  borderColor: '#1e293b',
  color: 'var(--ka-text)',
}

const labelClass = 'text-xs mb-1 block'
const muted = { color: 'var(--ka-muted)' }

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function blankValues(status: Status): TaskFormValues {
  return {
    title: '', description: '', status, priority: 'medium',
    assignee_id: null, points: null, labels: [], sprint_id: null,
  }
}

/**
 * The new-ticket and edit form. Editing records what the ticket held when the
 * form opened and saves only the fields the user changed, conditional on the
 * ticket not having changed since; a conflict keeps the form and its text.
 */
export default function TaskModal({
  projectId,
  initialStatus,
  task,
  onClose,
  onSuccess,
  onCreated,
}: {
  projectId: string
  initialStatus?: Status
  task?: Task
  onClose: () => void
  onSuccess?: (message: string) => void
  /** The ticket just created (the page selects it). */
  onCreated?: (task: Task) => void
}) {
  const isEdit = !!task
  const qc = useQueryClient()
  const { data: users = [] } = useUsers()
  const { data: sprintSummaries = [] } = useSprints(projectId)
  const createTask = useCreateTask()
  const updateTask = useUpdateTask()

  const [base, setBase] = useState<FormBase>(() =>
    task ? formBase(toFormValues(task), task.updated_at) : formBase(blankValues(initialStatus ?? 'backlog'), ''),
  )
  const [text, setText] = useState<FormText>(base.text)
  const [conflict, setConflict] = useState(false)
  const [clashes, setClashes] = useState<(keyof TaskFormValues)[]>([])
  const [reloading, setReloading] = useState(false)
  const [error, setError] = useState('')
  // The error says the session ended: signing in again makes it untrue.
  const [sessionError, setSessionError] = useState(false)
  // An edit answers the last error.
  const edit = (k: keyof FormText) => (e: { target: { value: string } }) => {
    const value = e.target.value
    setText(t => ({ ...t, [k]: value }))
    setError('')
    setSessionError(false)
  }
  // Where the last press began: a drag from a box that ends on the backdrop
  // is not a click on the backdrop.
  const pressedBackdrop = useRef(false)
  const [blockerQuery, setBlockerQuery] = useState('')
  const [blockerResults, setBlockerResults] = useState<TaskSummary[]>([])
  const [selectedBlockers, setSelectedBlockers] = useState<TaskSummary[]>(
    task?.blocker_details?.filter((b): b is TaskSummary => b != null) ?? []
  )
  const [showDropdown, setShowDropdown] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const addBlocker = useAddBlocker()
  const removeBlocker = useRemoveBlocker()

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      // Only an Escape meant for this form: not one pressed in something drawn
      // above it, such as the sign-in overlay after the session ends.
      const t = e.target
      const here = !(t instanceof Node) || t === document.body || t === document.documentElement || !!dialogRef.current?.contains(t)
      if (here) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const signedIn = useEffectEvent(() => {
    if (!sessionError) return
    setError('')
    setSessionError(false)
  })
  useEffect(() => onSignedIn(() => signedIn()), [])

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    // An emptied box is cleared by its change handler.
    if (!blockerQuery.trim()) return
    debounceRef.current = setTimeout(async () => {
      try {
        const resp = await api.searchTasks(blockerQuery, projectId)
        const results = (resp.tasks ?? []).filter(ts => ts.id !== task?.id)
        setBlockerResults(results)
        setShowDropdown(results.length > 0)
      } catch {
        // ignore search errors
      }
    }, 300)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [blockerQuery, projectId, task?.id])

  // A blocker is added or removed at once; if the server refuses, the chip
  // goes back to how it was and the form says why.
  function selectBlocker(ts: TaskSummary) {
    setSelectedBlockers(prev => [...prev, ts])
    setBlockerQuery('')
    setBlockerResults([])
    setShowDropdown(false)
    if (task) {
      setError('')
      addBlocker.mutate(
        { taskId: task.id, blockerId: ts.id },
        {
          onError: e => {
            setSelectedBlockers(prev => prev.filter(b => b.id !== ts.id))
            setError(`Could not add ${ts.id} as a blocker: ${message(e)}`)
          },
        },
      )
    }
  }

  function deselectBlocker(ts: TaskSummary) {
    setSelectedBlockers(prev => prev.filter(b => b.id !== ts.id))
    if (task) {
      setError('')
      removeBlocker.mutate(
        { taskId: task.id, blockerId: ts.id },
        {
          onError: e => {
            setSelectedBlockers(prev => (prev.some(b => b.id === ts.id) ? prev : [...prev, ts]))
            setError(`Could not remove the blocker ${ts.id}: ${message(e)}`)
          },
        },
      )
    }
  }

  // The form holds something the user typed that is not saved.
  const dirty = (Object.keys(text) as (keyof FormText)[]).some(k => text[k] !== base.text[k]) || blockerQuery.trim() !== ''

  function onBackdropClick(e: React.MouseEvent) {
    const fromBackdrop = pressedBackdrop.current
    pressedBackdrop.current = false
    if (e.target !== e.currentTarget || !fromBackdrop) return
    if (dirty && !window.confirm('Discard what you typed in this form?')) return
    onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!text.title.trim()) {
      setError('Title is required')
      return
    }
    setError('')
    const current = readForm(text, base)

    if (task) {
      const patch = buildTaskPatch(base.values, current, base.updatedAt)
      if (!patch) {
        onClose()
        return
      }
      try {
        await updateTask.mutateAsync({ id: task.id, input: patch })
        onSuccess?.(`Updated ${task.id}`)
        onClose()
      } catch (err) {
        if (err instanceof ConflictError) setConflict(true)
        else {
          setError(`Could not save: ${message(err)}`)
          setSessionError(err instanceof UnauthorizedError)
        }
      }
      return
    }

    const input: CreateTaskInput = {
      title: current.title,
      description: current.description,
      project_id: projectId,
      priority: current.priority,
      status: current.status,
      assignee_id: current.assignee_id ?? undefined,
      points: current.points ?? undefined,
      labels: current.labels,
      sprint_id: current.sprint_id ?? undefined,
    }
    try {
      const made = await createTask.mutateAsync(input)
      onSuccess?.(`Created ${made.id}`)
      onCreated?.(made)
      onClose()
    } catch (err) {
      setError(`Could not create the task: ${message(err)}`)
      setSessionError(err instanceof UnauthorizedError)
    }
  }

  // Re-read the ticket and start again from what it holds now, keeping every
  // edit the user made. A field both sides changed keeps the user's text and
  // is named, so the user can look before saving over it.
  async function reload() {
    if (!task) return
    setReloading(true)
    try {
      const fresh = await qc.fetchQuery({ queryKey: keys.task(task.id), queryFn: () => api.getTask(task.id), staleTime: 0 })
      const server = toFormValues(fresh)
      const current = readForm(text, base)
      const rebased = rebaseForm(base.values, current, server)
      const serverText = toFormText(server)
      const next = { ...serverText }
      for (const k of FORM_FIELDS) {
        if (!sameValue(current[k], base.values[k])) next[k] = text[k]
      }
      setBase({ values: server, text: serverText, updatedAt: fresh.updated_at })
      setText(next)
      setClashes(rebased.clashes)
      setConflict(false)
      setError('')
    } catch (err) {
      setError(`Could not reload the ticket: ${message(err)}`)
    } finally {
      setReloading(false)
    }
  }

  const isPending = createTask.isPending || updateTask.isPending

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50"
      style={{ background: 'rgba(0,0,0,0.6)' }}
      onMouseDown={e => { pressedBackdrop.current = e.target === e.currentTarget }}
      onClick={onBackdropClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? `Edit ${task.id}` : 'New Task'}
        className="w-full max-w-lg rounded-xl border p-6 shadow-2xl"
        style={{ background: 'var(--ka-bg)', borderColor: '#1e293b' }}
        onClick={e => e.stopPropagation()}
      >
        <h2 className="text-base font-bold mb-4" style={{ color: 'var(--ka-text)' }}>
          {isEdit ? `Edit ${task.id}` : 'New Task'}
        </h2>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <input
            autoFocus
            placeholder="Title *"
            value={text.title}
            onChange={edit('title')}
            readOnly={reloading}
            className="w-full px-3 py-2 rounded border text-sm"
            style={fieldStyle}
          />

          <textarea
            placeholder="Description"
            value={text.description}
            onChange={edit('description')}
            readOnly={reloading}
            rows={3}
            className="w-full px-3 py-2 rounded border text-sm resize-none"
            style={fieldStyle}
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-priority" className={labelClass} style={muted}>Priority</label>
              <select
                id="task-priority"
                value={text.priority}
                onChange={edit('priority')}
                disabled={reloading}
                className="w-full px-3 py-2 rounded border text-sm"
                style={fieldStyle}
              >
                {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="task-status" className={labelClass} style={muted}>Status</label>
              <select
                id="task-status"
                value={text.status}
                onChange={edit('status')}
                disabled={reloading}
                className="w-full px-3 py-2 rounded border text-sm"
                style={fieldStyle}
              >
                {STATUS_ORDER.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-assignee" className={labelClass} style={muted}>Assignee</label>
              <select
                id="task-assignee"
                value={text.assignee_id}
                onChange={edit('assignee_id')}
                disabled={reloading}
                className="w-full px-3 py-2 rounded border text-sm"
                style={fieldStyle}
              >
                <option value="">— unassigned —</option>
                {users.map(u => (
                  <option key={u.id} value={u.id}>{u.display_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-points" className={labelClass} style={muted}>Points</label>
              <input
                id="task-points"
                type="number"
                placeholder="Points"
                value={text.points}
                onChange={edit('points')}
                readOnly={reloading}
                min="0"
                className="w-full px-3 py-2 rounded border text-sm"
                style={fieldStyle}
              />
            </div>
          </div>

          {sprintSummaries.length > 0 && (
            <div>
              <label htmlFor="task-sprint" className={labelClass} style={muted}>Sprint</label>
              <select
                id="task-sprint"
                value={text.sprint_id}
                onChange={edit('sprint_id')}
                disabled={reloading}
                className="w-full px-3 py-2 rounded border text-sm"
                style={fieldStyle}
              >
                <option value="">— no sprint —</option>
                {sprintSummaries.map(ss => (
                  <option key={ss.sprint.id} value={ss.sprint.id}>{ss.sprint.name}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="task-labels" className={labelClass} style={muted}>Labels (comma-separated)</label>
            <input
              id="task-labels"
              placeholder="bug, frontend, …"
              value={text.labels}
              onChange={edit('labels')}
              readOnly={reloading}
              className="w-full px-3 py-2 rounded border text-sm"
              style={fieldStyle}
            />
          </div>

          {/* Blocked by — edit mode only */}
          {isEdit && (
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--ka-muted)' }}>
                Blocked by
              </label>
              {/* Chips */}
              <div className="flex flex-wrap gap-1 mb-1">
                {selectedBlockers.map(b => (
                  <span
                    key={b.id}
                    className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded"
                    style={{
                      background: b.project_id !== projectId ? '#1e3a5f' : '#7f1d1d',
                      color: b.project_id !== projectId ? '#93c5fd' : 'var(--ka-red)',
                    }}
                  >
                    {b.project_id !== projectId && <span>↗</span>}
                    {b.id} {b.title}
                    <button
                      type="button"
                      onClick={() => deselectBlocker(b)}
                      className="ml-1 opacity-60 hover:opacity-100"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {/* Search input */}
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search tasks to add as blocker…"
                  value={blockerQuery}
                  onChange={e => {
                    setBlockerQuery(e.target.value)
                    if (!e.target.value.trim()) {
                      setBlockerResults([])
                      setShowDropdown(false)
                    }
                  }}
                  onFocus={() => blockerResults.length > 0 && setShowDropdown(true)}
                  onBlur={() => setShowDropdown(false)}
                  className="w-full text-xs px-2 py-1 rounded border"
                  style={{
                    background: 'var(--ka-inset)',
                    borderColor: '#1e293b',
                    color: 'var(--ka-text)',
                    outline: 'none',
                  }}
                />
                {showDropdown && (
                  <div
                    className="absolute z-10 w-full mt-1 rounded border shadow-lg"
                    style={{ background: 'var(--ka-panel)', borderColor: '#1e293b', maxHeight: 200, overflowY: 'auto' }}
                  >
                    {blockerResults.filter(ts => !selectedBlockers.some(b => b.id === ts.id)).map(ts => (
                      <button
                        key={ts.id}
                        type="button"
                        onMouseDown={() => selectBlocker(ts)}
                        className="w-full text-left text-xs px-3 py-1.5 hover:bg-blue-900"
                        style={{ color: 'var(--ka-text)' }}
                      >
                        {ts.project_id !== projectId && (
                          <span className="text-blue-400 mr-1">[{ts.project_id}]</span>
                        )}
                        <span className="font-mono mr-1">{ts.id}</span>
                        {ts.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {conflict && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-xs rounded border px-3 py-2"
              style={{ borderColor: 'var(--ka-orange)', color: 'var(--ka-text)' }}
            >
              <span className="flex-1">This ticket changed since you opened it.</span>
              <button
                type="button"
                onClick={reload}
                disabled={reloading}
                className="px-2 py-1 rounded"
                style={{ background: 'var(--ka-accent)', color: 'white', opacity: reloading ? 0.7 : 1 }}
              >
                {reloading ? 'Reloading…' : 'Reload'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-2 py-1 rounded border"
                style={{ borderColor: '#1e293b', color: 'var(--ka-muted)' }}
              >
                Cancel
              </button>
            </div>
          )}

          {clashes.length > 0 && (
            <p className="text-xs" style={{ color: 'var(--ka-orange)' }}>
              Also changed meanwhile: {clashes.map(k => FIELD_NAME[k]).join(', ')} — your text is kept.
            </p>
          )}

          {error && (
            <p className="text-xs" style={{ color: 'var(--ka-red)' }}>{error}</p>
          )}

          <div className="flex gap-2 justify-end mt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded border"
              style={{ borderColor: '#1e293b', color: 'var(--ka-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 text-sm rounded font-medium"
              style={{
                background: 'var(--ka-accent)',
                color: 'white',
                opacity: isPending ? 0.7 : 1,
              }}
            >
              {isPending ? 'Saving…' : isEdit ? 'Save' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
