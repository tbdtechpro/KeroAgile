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

// Only the list of rows scrolls; the heading, the filter box, BOARD and the
// buttons under it stay on screen however many projects there are.
const ROWS = 'flex flex-col gap-0.5 min-h-0 shrink overflow-y-auto'

export default function ProjectSidebar({
  projectId,
  sprintFilter,
  onSelectProject,
  onSelectSprint,
  focused,
  onToast,
  boardCounts,
}: {
  projectId: string | null
  sprintFilter: SprintFilter
  /** `replace` for a cursor move (j/k): the page replaces the URL rather than adding to history. */
  onSelectProject: (id: string, opts?: { replace?: boolean }) => void
  onSelectSprint: (filter: SprintFilter) => void
  focused: boolean
  onToast: (msg: string, type: 'success' | 'error') => void
  /** The open project's tickets per status, counted from the board itself. */
  boardCounts?: Record<Status, number> | null
}) {
  const { data: projects = [] } = useProjects()
  const { data: sprints = [] } = useSprints(projectId ?? undefined)
  const createSprint = useCreateSprint(projectId ?? '')

  const [mode, setMode] = useState<'projects' | 'sprints'>('projects')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [showAddSynced, setShowAddSynced] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const filterRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLInputElement>(null)
  const currentRef = useRef<HTMLButtonElement>(null)
  const sending = useRef(false)

  const shown = sortAndFilterProjects(projects, query)
  const current = projects.find(p => p.id === projectId)
  const counts = boardCounts ?? current?.counts
  const sprintRows: SprintRow[] = [
    ...FIXED_ROWS,
    ...sprints.map((s): SprintRow => ({ label: s.sprint.name, filter: { kind: 'sprint', id: s.sprint.id }, summary: s })),
  ]
  // The highlighted sprint row is the filter in force, however it was set
  // (a row here, r, Back, a link into another project).
  const sprintCursor = Math.max(sprintRows.findIndex(r => sameFilter(r.filter, sprintFilter)), 0)

  useEffect(() => { if (creating) newRef.current?.focus() }, [creating])

  // Keep the current row in view as the cursor moves.
  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [projectId, mode, sprintCursor, shown.length, sprintRows.length])

  function focusBox() { boxRef.current?.focus() }

  function moveProject(delta: number) {
    if (shown.length === 0) return
    const at = shown.findIndex(p => p.id === projectId)
    const next = Math.min(Math.max(at + delta, 0), shown.length - 1)
    if (next !== at || at < 0) onSelectProject(shown[next].id, { replace: true })
  }

  function moveSprint(delta: number) {
    const next = Math.min(Math.max(sprintCursor + delta, 0), sprintRows.length - 1)
    if (next !== sprintCursor) onSelectSprint(sprintRows[next].filter)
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
      else if (e.key === 'Enter' && projectId) setMode('sprints')
      else if (e.key === '/') filterRef.current?.focus()
      else handled = false
    } else {
      if (down) moveSprint(1)
      else if (up) moveSprint(-1)
      else if (e.key === 'Enter') {
        // As in the terminal UI: apply the highlighted row, back to the projects.
        onSelectSprint(sprintRows[sprintCursor].filter)
        setMode('projects')
      } else if (e.key === 'Escape') setMode('projects')
      else if (e.key === 'n') setCreating(true)
      else handled = false
    }
    if (handled) e.preventDefault()
  }

  function submitSprint(e: React.FormEvent) {
    e.preventDefault()
    const name = newName.trim()
    // One sprint per submit: a second Enter while the first is on its way does nothing.
    if (!name || sending.current || createSprint.isPending) return
    sending.current = true
    createSprint.mutate(name, {
      onSuccess: () => { setCreating(false); setNewName(''); focusBox() },
      onError: err => onToast(err instanceof Error ? err.message : 'Could not create the sprint', 'error'),
      onSettled: () => { sending.current = false },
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
      className="flex flex-col h-full min-h-0 overflow-hidden rounded border p-2 text-xs outline-none"
      style={{
        background: 'var(--ka-panel)',
        borderColor: focused ? 'var(--ka-accent)' : tint('var(--ka-muted)', 40),
      }}
    >
      {mode === 'projects' ? (
        <>
          <p className="font-bold mb-1 shrink-0" style={muted}>PROJECTS</p>
          <input
            ref={filterRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusBox() }
            }}
            placeholder="filter"
            aria-label="Filter projects"
            className="w-full mb-1 px-2 py-1 rounded border outline-none shrink-0"
            style={{ background: 'var(--ka-inset)', borderColor: tint('var(--ka-muted)', 40), color: 'var(--ka-text)' }}
          />
          <div data-testid="sidebar-rows" className={ROWS}>
            {shown.map(p => (
              <button
                key={p.id}
                ref={p.id === projectId ? currentRef : undefined}
                type="button"
                tabIndex={-1}
                data-testid="project-row"
                onClick={() => { onSelectProject(p.id); focusBox() }}
                className="w-full flex items-center gap-2 text-left px-2 py-1 rounded shrink-0 min-w-0"
                style={rowStyle(p.id === projectId)}
              >
                <span className="truncate flex-1 min-w-0">
                  {p.id === projectId ? '▶ ' : '  '}<span>{p.name}</span>
                </span>
                {typeof p.open === 'number' && (
                  <span className="shrink-0" title={`${p.open} open tickets`} style={muted}>{p.open}</span>
                )}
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
            className="text-left mb-1 shrink-0"
            style={muted}
          >
            ◂ PROJECTS
          </button>
          <p className="font-bold truncate shrink-0" style={{ color: 'var(--ka-accent-lt)' }}>{current?.name ?? projectId}</p>
          <p className="font-bold my-1 shrink-0" style={muted}>SPRINTS</p>
          <div data-testid="sidebar-rows" className={ROWS}>
            {sprintRows.map((r, i) => (
              <button
                key={r.filter.kind === 'sprint' ? `s${r.filter.id}` : r.filter.kind}
                ref={i === sprintCursor ? currentRef : undefined}
                type="button"
                tabIndex={-1}
                onClick={() => { onSelectSprint(r.filter); focusBox() }}
                className="w-full text-left px-2 py-1 rounded truncate shrink-0"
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
            <form onSubmit={submitSprint} className="mt-2 shrink-0">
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
        <div className="mt-3 shrink-0" data-testid="board-summary">
          <p className="font-bold" style={muted}>BOARD</p>
          {BOARD.map(b => (
            <div key={b.status} className="flex justify-between pl-2">
              <span style={{ color: b.color }}>{b.label}</span>
              <span>{counts?.[b.status] ?? 0}</span>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 shrink-0" style={muted}>{mode === 'projects' ? '↵ sprints' : 'n new · esc back'}</p>

      <div className="mt-auto pt-3 shrink-0">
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
