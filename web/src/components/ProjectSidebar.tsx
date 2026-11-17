import { useEffect, useRef, useState } from 'react'
import { useProjects, useSprints, useCreateSprint } from '../api/queries'
import { sortAndFilterProjects, type SprintFilter } from '../lib/projects'
import { tint } from '../lib/colour'
import type { SprintSummary, Status } from '../api/types'
import UnfiledFiles from './UnfiledFiles'
import { AddSyncedProjectModal } from './AddSyncedProjectModal'

// BOARD counts, in the terminal UI's order and colours.
const BOARD: { status: Status; label: string; color: string }[] = [
  { status: 'backlog', label: 'Backlog', color: 'var(--ka-yellow)' },
  { status: 'todo', label: 'Todo', color: 'var(--ka-orange)' },
  { status: 'in_progress', label: 'In Progress', color: 'var(--ka-green)' },
  { status: 'review', label: 'Review', color: 'var(--ka-accent-lt)' },
  { status: 'done', label: 'Done', color: 'var(--ka-muted)' },
]

type SprintRow = { label: string; filter: SprintFilter; summary?: SprintSummary }

const FIXED_ROWS: SprintRow[] = [
  { label: 'All tasks', filter: { kind: 'all' } },
  { label: 'No sprint', filter: { kind: 'none' } },
  { label: 'My tasks only', filter: { kind: 'mine' } },
]

function sameFilter(a: SprintFilter, b: SprintFilter): boolean {
  return a.kind === b.kind && (a.kind !== 'sprint' || (b.kind === 'sprint' && a.id === b.id))
}

const muted = { color: 'var(--ka-muted)' }

export default function ProjectSidebar({
  projectId,
  sprintFilter,
  onSelectProject,
  onSelectSprint,
  focused,
  onToast,
}: {
  projectId: string | null
  sprintFilter: SprintFilter
  onSelectProject: (id: string) => void
  onSelectSprint: (filter: SprintFilter) => void
  focused: boolean
  onToast: (msg: string, type: 'success' | 'error') => void
}) {
  const { data: projects = [] } = useProjects()
  const { data: sprints = [] } = useSprints(projectId ?? undefined)
  const createSprint = useCreateSprint(projectId ?? '')

  const [mode, setMode] = useState<'projects' | 'sprints'>('projects')
  const [query, setQuery] = useState('')
  const [sprintCursor, setSprintCursor] = useState(0)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [showAddSynced, setShowAddSynced] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLInputElement>(null)

  const shown = sortAndFilterProjects(projects, query)
  const current = projects.find(p => p.id === projectId)
  const sprintRows: SprintRow[] = [
    ...FIXED_ROWS,
    ...sprints.map((s): SprintRow => ({ label: s.sprint.name, filter: { kind: 'sprint', id: s.sprint.id }, summary: s })),
  ]

  useEffect(() => { if (creating) newRef.current?.focus() }, [creating])

  function focusBox() { boxRef.current?.focus() }

  function enterSprints() {
    const at = sprintRows.findIndex(r => sameFilter(r.filter, sprintFilter))
    setSprintCursor(Math.max(at, 0))
    setMode('sprints')
  }

  function moveProject(delta: number) {
    if (shown.length === 0) return
    const at = shown.findIndex(p => p.id === projectId)
    const next = Math.min(Math.max(at + delta, 0), shown.length - 1)
    if (next !== at || at < 0) onSelectProject(shown[next].id)
  }

  function moveSprint(delta: number) {
    const next = Math.min(Math.max(sprintCursor + delta, 0), sprintRows.length - 1)
    if (next === sprintCursor) return
    setSprintCursor(next)
    onSelectSprint(sprintRows[next].filter)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // Keys typed in the filter box or the new-sprint form are not list keys.
    // Nor are keys from other fields and buttons, or Ctrl/Cmd/Alt combinations.
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target instanceof Element && e.target.closest('input, textarea, select, button, [contenteditable]')) return
    const down = e.key === 'j' || e.key === 'ArrowDown'
    const up = e.key === 'k' || e.key === 'ArrowUp'
    let handled = true
    if (mode === 'projects') {
      if (down) moveProject(1)
      else if (up) moveProject(-1)
      else if (e.key === 'Enter' && projectId) enterSprints()
      else if (e.key === '/') filterRef.current?.focus()
      else handled = false
    } else {
      if (down) moveSprint(1)
      else if (up) moveSprint(-1)
      else if (e.key === 'Enter') setMode('projects')
      else if (e.key === 'Escape') setMode('projects')
      else if (e.key === 'n') setCreating(true)
      else handled = false
    }
    if (handled) e.preventDefault()
  }

  function submitSprint(e: React.FormEvent) {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    createSprint.mutate(name, {
      onSuccess: () => { setCreating(false); setNewName(''); focusBox() },
      onError: err => onToast(err instanceof Error ? err.message : 'Could not create the sprint', 'error'),
    })
  }

  const rowStyle = (active: boolean) => ({
    background: active ? tint('var(--ka-accent)', 25) : 'transparent',
    color: active ? 'var(--ka-accent-lt)' : 'var(--ka-text)',
  })

  return (
    <>
    <div
      ref={boxRef}
      data-testid="project-sidebar"
      data-panel="sidebar"
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="flex flex-col h-full overflow-y-auto rounded border p-2 text-xs outline-none"
      style={{
        background: 'var(--ka-panel)',
        borderColor: focused ? 'var(--ka-accent)' : tint('var(--ka-muted)', 40),
      }}
    >
      {mode === 'projects' ? (
        <>
          <p className="font-bold mb-1" style={muted}>PROJECTS</p>
          <input
            ref={filterRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusBox() }
            }}
            placeholder="filter"
            aria-label="Filter projects"
            className="w-full mb-1 px-2 py-1 rounded border outline-none"
            style={{ background: 'var(--ka-inset)', borderColor: tint('var(--ka-muted)', 40), color: 'var(--ka-text)' }}
          />
          <div className="flex flex-col gap-0.5">
            {shown.map(p => (
              <button
                key={p.id}
                type="button"
                tabIndex={-1}
                data-testid="project-row"
                onClick={() => { onSelectProject(p.id); focusBox() }}
                className="w-full text-left px-2 py-1 rounded truncate"
                style={rowStyle(p.id === projectId)}
              >
                {p.id === projectId ? '▶ ' : '  '}<span>{p.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => { setMode('projects'); focusBox() }}
            className="text-left mb-1"
            style={muted}
          >
            ◂ PROJECTS
          </button>
          <p className="font-bold truncate" style={{ color: 'var(--ka-accent-lt)' }}>{current?.name ?? projectId}</p>
          <p className="font-bold my-1" style={muted}>SPRINTS</p>
          <div className="flex flex-col gap-0.5">
            {sprintRows.map((r, i) => (
              <button
                key={r.filter.kind === 'sprint' ? `s${r.filter.id}` : r.filter.kind}
                type="button"
                tabIndex={-1}
                onClick={() => { setSprintCursor(i); onSelectSprint(r.filter); focusBox() }}
                className="w-full text-left px-2 py-1 rounded truncate"
                style={rowStyle(i === sprintCursor)}
              >
                {i === sprintCursor ? '▶ ' : '  '}
                {r.summary ? (
                  <>
                    <span style={{ color: r.summary.sprint.status === 'active' ? 'var(--ka-green)' : undefined }}>
                      {r.summary.sprint.status === 'active' ? '▶' : r.summary.sprint.status === 'closed' ? '✓' : '○'}
                    </span>{' '}
                    {r.label}  <span className="opacity-60">{r.summary.task_count}</span>
                  </>
                ) : <span>{r.label}</span>}
              </button>
            ))}
          </div>
          {creating && (
            <form onSubmit={submitSprint} className="mt-2">
              <label className="block mb-1" style={muted} htmlFor="new-sprint-name">New sprint</label>
              <input
                id="new-sprint-name"
                ref={newRef}
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCreating(false); setNewName(''); focusBox() }
                }}
                className="w-full px-2 py-1 rounded border outline-none"
                style={{ background: 'var(--ka-inset)', borderColor: 'var(--ka-accent)', color: 'var(--ka-text)' }}
              />
            </form>
          )}
        </>
      )}

      {current && (
        <div className="mt-3">
          <p className="font-bold" style={muted}>BOARD</p>
          {BOARD.map(b => (
            <div key={b.status} className="flex justify-between pl-2">
              <span style={{ color: b.color }}>{b.label}</span>
              <span>{current.counts?.[b.status] ?? 0}</span>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3" style={muted}>{mode === 'projects' ? '↵ sprints' : 'n new · esc back'}</p>

      <div className="mt-auto pt-3">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setShowAddSynced(true)}
          className="px-2 py-1 rounded mb-1 opacity-70 hover:opacity-100"
          style={{ color: 'var(--ka-accent-lt)', background: 'var(--ka-surface)' }}
        >
          + Add synced project
        </button>
        <UnfiledFiles projectId={projectId} onToast={onToast} />
      </div>
    </div>
    {showAddSynced && <AddSyncedProjectModal onClose={() => { setShowAddSynced(false); focusBox() }} />}
    </>
  )
}
