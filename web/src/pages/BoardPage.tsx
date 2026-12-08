import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { keys, useProjects, useTasks, useSprints } from '../api/queries'
import type { SprintSummary, Status, Task } from '../api/types'
import { useToast } from '../hooks/useToast'
import { useRoute } from '../hooks/useRoute'
import { useBoardKeys } from '../hooks/useBoardKeys'
import { getCurrentUserId } from '../api/client'
import { groupTasks, neighbourOf, revealOptions, STATUS_LABEL, visibleIds } from '../lib/board'
import { isTextField, type Panel } from '../lib/keys'
import { sortAndFilterProjects, type SprintFilter } from '../lib/projects'
import { tint } from '../lib/colour'
import AppHeader from '../components/AppHeader'
import BoardList from '../components/BoardList'
import ProjectSidebar from '../components/ProjectSidebar'
import StatusBar from '../components/StatusBar'
import TaskModal from '../components/TaskModal'
import TaskDetail from '../components/TaskDetail'
import ErrorBoundary, { LoadError } from '../components/ErrorBoundary'
import KeyHelp from '../components/KeyHelp'
import { SyncStatus } from '../components/SyncStatus'
import { FrozenProjectBanner } from '../components/FrozenProjectBanner'

type ModalState = { open: false } | { open: true; task?: Task }

// What narrows the board, kept per project: switching project (by the
// sidebar or the back button) starts from the whole board again.
type Scope = { projectId: string | null; sprint: SprintFilter; chosenSprintId: number | null; filter: string }

const ALL: SprintFilter = { kind: 'all' }
const muted = { color: 'var(--ka-muted)' }

// A ticket changed from this page in the last few seconds (moved, edited,
// deleted): when it leaves the board the user expects the selection to move.
const OWN_CHANGE_MS = 10_000
function changedHere(qc: QueryClient, id: string): boolean {
  const since = Date.now() - OWN_CHANGE_MS
  return qc.getMutationCache().getAll().some(m => {
    const v = m.state.variables
    const target = typeof v === 'string' ? v : v && typeof v === 'object' ? (v as { id?: unknown }).id : undefined
    return target === id && m.state.submittedAt >= since
  })
}

// A box the user writes in (not a select, which is picked from).
function holdsText(target: EventTarget | null): boolean {
  return isTextField(target) && !(target instanceof HTMLSelectElement)
}

type LastOn = { id: string; ids: string[]; key: string; task: Task }

function scopeCaption(scope: Scope, sprints: SprintSummary[]): string {
  const name = (id: number) => sprints.find(s => s.sprint.id === id)?.sprint.name ?? `sprint ${id}`
  const f = scope.sprint
  const label =
    f.kind === 'all' ? 'All tasks' : f.kind === 'none' ? 'No sprint' : f.kind === 'mine' ? 'My tasks only' : `Sprint: ${name(f.id)}`
  const chosen = scope.chosenSprintId
  if (chosen === null || (f.kind === 'sprint' && f.id === chosen)) return label
  return `${label} · chosen: ${name(chosen)}`
}

/**
 * The terminal UI's three panels: projects, the board as one list grouped by
 * status, and the selected ticket. The URL (/p/<project>/<ticket>) says which
 * project and ticket are on show.
 */
export default function BoardPage({ nav }: { nav?: ReactNode }) {
  const [route, navigate] = useRoute()
  const projectsQ = useProjects()
  const projects = useMemo(() => projectsQ.data ?? [], [projectsQ.data])
  const first = useMemo(() => sortAndFilterProjects(projects, '')[0] ?? null, [projects])
  const project = projects.find(p => p.id === route.projectId) ?? first
  const projectId = project?.id ?? null

  // No project, or one that does not exist, in the URL: show the first by
  // name, and make the URL say so without adding a history entry.
  useEffect(() => {
    if (projectId && projectId !== route.projectId) navigate({ projectId, ticketId: null }, { replace: true })
  }, [projectId, route.projectId, navigate])

  const [scopeState, setScope] = useState<Scope>({ projectId: null, sprint: ALL, chosenSprintId: null, filter: '' })
  const scope: Scope =
    scopeState.projectId === projectId ? scopeState : { projectId, sprint: ALL, chosenSprintId: null, filter: '' }
  const updateScope = (patch: Partial<Scope>) => setScope({ ...scope, ...patch })

  const [doneExpanded, setDoneExpanded] = useState(false)
  const [focus, setFocus] = useState<Panel>('board')
  const [modal, setModal] = useState<ModalState>({ open: false })
  const [revealedKey, setRevealedKey] = useState<string | null>(null)
  const [lastOn, setLastOn] = useState<LastOn | null>(null)
  // The ticket whose note box holds unsent text, and the one whose text box
  // has the cursor: either keeps that ticket on show while it is written in.
  const [draftFor, setDraftFor] = useState<string | null>(null)
  const [typingFor, setTypingFor] = useState<string | null>(null)
  // Set when the board moved the selection by itself (the ticket moved or
  // went elsewhere); ticket keys wait until the user moves or picks a row.
  const [notice, setNotice] = useState<string | null>(null)
  const [leftSeen, setLeftSeen] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()
  const { toasts, push: pushToast, dismiss } = useToast()

  const tasksQ = useTasks({ project_id: projectId ?? undefined })
  const { data: sprints = [] } = useSprints(projectId ?? undefined)
  const tasks = useMemo(() => tasksQ.data ?? [], [tasksQ.data])
  const me = getCurrentUserId()
  // The sidebar's BOARD counts, from the same tickets the board shows (the
  // project list's counts are only as fresh as its last load).
  const boardCounts = useMemo(() => {
    if (!tasksQ.data) return null
    const c: Record<Status, number> = { backlog: 0, todo: 0, in_progress: 0, review: 0, done: 0 }
    for (const t of tasksQ.data) c[t.status] = (c[t.status] ?? 0) + 1
    return c
  }, [tasksQ.data])

  // Undo whatever keeps ticket `id` off the board (collapsed Done, the /
  // filter, the sprint filter), so the selection is always a row on show.
  // The chosen sprint is kept.
  function unhide(id: string) {
    const opts = { doneExpanded, filter: scope.filter, sprint: scope.sprint, me }
    const next = revealOptions(tasks, id, opts)
    if (next === opts) return
    if (next.filter !== opts.filter || next.sprint !== opts.sprint) updateScope({ filter: next.filter, sprint: next.sprint })
    if (next.doneExpanded !== doneExpanded) setDoneExpanded(next.doneExpanded)
  }

  // Each time the URL names a new ticket (a link, a reload, back/forward, a
  // blocker click) reveal it, once its board has loaded. Done while rendering,
  // so the hidden ticket never flashes past; a filter typed later is not undone.
  // (A ticket not on the board yet, such as one just created, is revealed
  // when it arrives.)
  const revealKey = route.ticketId && tasks.some(t => t.id === route.ticketId) ? `${projectId}/${route.ticketId}` : null
  if (revealKey !== revealedKey) {
    setRevealedKey(revealKey)
    if (route.ticketId && revealKey) unhide(route.ticketId)
  }

  const sections = useMemo(
    () => groupTasks(tasks, { doneExpanded, filter: scope.filter, sprint: scope.sprint, me }),
    [tasks, doneExpanded, scope.filter, scope.sprint, me],
  )

  // The ticket named in the URL when it is a row on show. When a refresh, a
  // move or a filter takes it off the board, its neighbour (the URL follows);
  // otherwise the first row, as the terminal UI's cursor starts there. A
  // ticket being written in (a note drafted, a box with the cursor) stays on
  // show even off the board, so the text is not lost.
  const ids = visibleIds(sections)
  const idsKey = ids.join(' ')
  const want = route.ticketId
  const wantOn = !!want && ids.includes(want)
  const shownOn = wantOn ? want : want ? null : ids[0] ?? null
  const shownTask = shownOn ? tasks.find(t => t.id === shownOn) ?? null : null
  if (shownOn && shownTask && (lastOn?.id !== shownOn || lastOn.key !== idsKey || lastOn.task !== shownTask)) {
    setLastOn({ id: shownOn, ids, key: idsKey, task: shownTask })
  }
  const holdId = draftFor ?? typingFor
  const heldFound = holdId && (want === null || want === holdId)
    ? tasks.find(t => t.id === holdId) ?? (lastOn?.id === holdId ? lastOn.task : null)
    : null
  const heldTask = heldFound && heldFound.project_id === projectId ? heldFound : null
  const standIn = !heldTask && want && !wantOn && lastOn?.id === want ? neighbourOf(ids, want, lastOn.ids) : null
  const selectedId = heldTask ? heldTask.id : wantOn ? want : standIn ?? ids[0] ?? null
  const selected = heldTask ?? tasks.find(t => t.id === selectedId) ?? null
  // Why a held ticket is not a row: deleted, or moved out of view.
  let away: string | null = null
  if (heldTask && !ids.includes(heldTask.id)) {
    const now = tasks.find(t => t.id === heldTask.id)
    away = now
      ? `${now.id} is now ${STATUS_LABEL[now.status]} and off the board; it stays on show while you write.`
      : `${heldTask.id} is no longer on the board (deleted or moved elsewhere). Your text is kept while you stay on it; copy it before you leave.`
  }

  // Why the board moved the selection, when nobody here asked: the ticket
  // changed elsewhere (another status, deleted). A filter, a sprint or the
  // user's own move, edit or delete moving it is not news.
  let leftWhy: string | null = null
  if (standIn && want && lastOn && !changedHere(qc, want)) {
    const now = tasks.find(t => t.id === want)
    if (!now) leftWhy = `${want} is no longer on the board; now showing ${standIn}`
    else if (now.status !== lastOn.task.status) leftWhy = `${want} moved to ${STATUS_LABEL[now.status]}; now showing ${standIn}`
    else if (now.updated_at !== lastOn.task.updated_at) leftWhy = `${want} changed and left the board; now showing ${standIn}`
  }

  // Said once per move (while the URL catches up the same move is seen again).
  const leftKey = leftWhy ? `${want}>${standIn}` : null
  if (leftKey !== leftSeen) {
    setLeftSeen(leftKey)
    if (leftWhy) setNotice(leftWhy)
  }

  useEffect(() => {
    if (standIn) navigate({ projectId, ticketId: standIn }, { replace: true })
  }, [standIn, projectId, navigate])

  const onDraft = useCallback((id: string, has: boolean) => {
    setDraftFor(cur => (has ? id : cur === id ? null : cur))
  }, [])

  function selectProject(id: string, opts?: { replace?: boolean }) {
    setNotice(null)
    if (id !== projectId) navigate({ projectId: id, ticketId: null }, opts)
  }

  function selectTicket(id: string) {
    setNotice(null)
    navigate({ projectId, ticketId: id }, { replace: true })
  }

  // Select a ticket wherever it is: switch project if it is in another (its
  // board reveals it once loaded), else undo what hides it here. Pushes the URL.
  function revealTicket(id: string, pid: string | null = projectId) {
    setNotice(null)
    if (pid === projectId) unhide(id)
    navigate({ projectId: pid, ticketId: id })
  }

  // Focus back to the panel that had it (after a form or dialog closes).
  function focusPanel(p: Panel) {
    rootRef.current?.querySelector<HTMLElement>(`[data-panel="${p}"]`)?.focus()
  }

  function closeModal() {
    setModal({ open: false })
    focusPanel(focus)
  }

  // Choosing a sprint filters the board to it and makes it the target of s/S;
  // the other filters leave the chosen sprint alone.
  function selectSprint(f: SprintFilter) {
    updateScope({ sprint: f, chosenSprintId: f.kind === 'sprint' ? f.id : scope.chosenSprintId })
  }

  const chosen = scope.chosenSprintId
  const boardKeys = useBoardKeys({
    enabled: !modal.open,
    root: rootRef,
    focus,
    ids,
    selected,
    sprint: chosen === null ? null : { id: chosen, name: sprints.find(s => s.sprint.id === chosen)?.sprint.name ?? `sprint ${chosen}` },
    filter: scope.filter,
    notice,
    confirm: () => setNotice(null),
    select: selectTicket,
    newTicket: () => setModal({ open: true }),
    edit: t => setModal({ open: true, task: t }),
    toggleDone: () => setDoneExpanded(v => !v),
    setFilter: filter => updateScope({ filter }),
    // As in the terminal UI: reload the whole board, keeping the chosen
    // sprint, so tickets outside it can be added with s.
    refresh: () => {
      updateScope({ sprint: ALL })
      for (const key of ['tasks', 'projects', 'sprints']) qc.invalidateQueries({ queryKey: [key] })
    },
    toast: pushToast,
  })

  let body: ReactNode
  if (projectsQ.isError) {
    body = <LoadError title="Could not load the projects." error={projectsQ.error} onRetry={() => projectsQ.refetch()} />
  } else if (projectsQ.isLoading) {
    body = <p className="p-8 text-sm" style={muted}>Loading…</p>
  } else if (projects.length === 0) {
    body = (
      <div className="p-8">
        <p style={muted}>No projects found.</p>
        <p className="text-sm mt-2" style={muted}>
          Create one with:{' '}
          <code className="px-1 py-0.5 rounded" style={{ background: 'var(--ka-surface)' }}>
            KeroAgile project add MYAPP "My App"
          </code>
        </p>
      </div>
    )
  } else {
    body = (
      // Three columns from 1024 px up; below that the panels stack, so the
      // detail keeps the full width rather than a sliver beside the board.
      <main className="flex flex-col lg:flex-row flex-1 min-h-0 gap-2 p-2 overflow-y-auto lg:overflow-hidden">
        <section aria-label="Projects" className="shrink-0 h-80 lg:h-auto lg:w-[220px]" onFocus={() => setFocus('sidebar')}>
          <ProjectSidebar
            projectId={projectId}
            sprintFilter={scope.sprint}
            onSelectProject={selectProject}
            onSelectSprint={selectSprint}
            focused={focus === 'sidebar'}
            onToast={pushToast}
            boardCounts={boardCounts}
          />
        </section>
        <section aria-label="Board" className="shrink-0 h-[60vh] lg:h-auto lg:w-[320px] xl:w-[380px]" onFocus={() => setFocus('board')}>
          <BoardList
            sections={sections}
            selectedId={selected?.id ?? null}
            onSelect={selectTicket}
            onToggleDone={() => setDoneExpanded(v => !v)}
            filter={scope.filter}
            onFilter={filter => updateScope({ filter })}
            onNew={() => setModal({ open: true })}
            scope={scopeCaption(scope, sprints)}
            focused={focus === 'board'}
            loading={tasksQ.isLoading}
            loaded={tasksQ.data !== undefined}
            error={tasksQ.isError ? tasksQ.error : null}
            onRetry={() => tasksQ.refetch()}
            banner={project?.sync_status === 'frozen' && (
              <FrozenProjectBanner
                projectId={project.id}
                primaryUrl={project.sync_origin ?? ''}
                onDetach={() => alert('Detach is not yet implemented. Restart the server without this project in config to detach.')}
                onDelete={() => alert('Delete is not yet implemented.')}
              />
            )}
          />
        </section>
        <section
          aria-label="Ticket"
          data-testid="detail-panel"
          data-panel="detail"
          tabIndex={0}
          className="shrink-0 min-h-[60vh] lg:shrink lg:min-h-0 lg:flex-1 min-w-0 rounded border overflow-hidden outline-none"
          style={{ borderColor: focus === 'detail' ? 'var(--ka-accent)' : tint('var(--ka-muted)', 40) }}
          onFocus={e => {
            setFocus('detail')
            setTypingFor(holdsText(e.target) && selected ? selected.id : null)
          }}
          onBlur={() => setTypingFor(null)}
        >
          {selected ? (
            // A ticket that fails to render blanks only this panel; choosing
            // another ticket starts a fresh boundary.
            <ErrorBoundary key={selected.id} title="This ticket failed to show.">
              <TaskDetail
                task={selected}
                away={away}
                onDraft={onDraft}
                onEdit={t => setModal({ open: true, task: t })}
                onToast={pushToast}
                onOpenTicket={(pid, id) => revealTicket(id, pid)}
              />
            </ErrorBoundary>
          ) : (
            <p className="p-4 text-xs" style={muted}>{tasksQ.isLoading ? 'Loading…' : 'No ticket selected.'}</p>
          )}
        </section>
      </main>
    )
  }

  return (
    <div ref={rootRef} className="flex flex-col flex-1 min-h-0">
      <AppHeader title={project?.name}>{nav}</AppHeader>
      {body}
      <StatusBar message={toasts[toasts.length - 1] ?? null} onDismiss={dismiss} prompt={boardKeys.prompt ?? notice}>
        <SyncStatus />
      </StatusBar>
      {modal.open && projectId && (
        <TaskModal
          projectId={projectId}
          initialStatus={modal.task ? undefined : 'backlog'}
          task={modal.task}
          onClose={closeModal}
          onSuccess={msg => pushToast(msg, 'success')}
          onCreated={t => {
            // On the board at once (the refetch confirms it), then selected
            // and revealed past any filter that would hide it.
            qc.setQueryData<Task[]>(keys.tasks({ project_id: t.project_id }), old =>
              old && !old.some(x => x.id === t.id) ? [...old, t] : old,
            )
            revealTicket(t.id, t.project_id)
          }}
        />
      )}
      {boardKeys.help && <KeyHelp onClose={boardKeys.closeHelp} />}
    </div>
  )
}
