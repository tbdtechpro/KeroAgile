import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useProjects, useTasks, useSprints } from '../api/queries'
import type { SprintSummary, Task } from '../api/types'
import { useToast } from '../hooks/useToast'
import { useRoute } from '../hooks/useRoute'
import { useBoardKeys } from '../hooks/useBoardKeys'
import { getCurrentUserId } from '../api/client'
import { groupTasks, neighbourOf, revealOptions, visibleIds } from '../lib/board'
import type { Panel } from '../lib/keys'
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
  const [lastOn, setLastOn] = useState<{ id: string; ids: string[]; key: string } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const qc = useQueryClient()
  const { toasts, push: pushToast, dismiss } = useToast()

  const tasksQ = useTasks({ project_id: projectId ?? undefined })
  const { data: sprints = [] } = useSprints(projectId ?? undefined)
  const tasks = useMemo(() => tasksQ.data ?? [], [tasksQ.data])
  const me = getCurrentUserId()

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
  const revealKey = route.ticketId && tasksQ.data ? `${projectId}/${route.ticketId}` : null
  if (revealKey !== revealedKey) {
    setRevealedKey(revealKey)
    if (route.ticketId && tasksQ.data) unhide(route.ticketId)
  }

  const sections = useMemo(
    () => groupTasks(tasks, { doneExpanded, filter: scope.filter, sprint: scope.sprint, me }),
    [tasks, doneExpanded, scope.filter, scope.sprint, me],
  )

  // The ticket named in the URL when it is a row on show. When a refresh, a
  // move or a filter takes it off the board, its neighbour (the URL follows);
  // otherwise the first row, as the terminal UI's cursor starts there.
  const ids = visibleIds(sections)
  const idsKey = ids.join(' ')
  const want = route.ticketId
  const wantOn = !!want && ids.includes(want)
  if (wantOn && (lastOn?.id !== want || lastOn.key !== idsKey)) setLastOn({ id: want, ids, key: idsKey })
  const standIn = want && !wantOn && lastOn?.id === want ? neighbourOf(ids, want, lastOn.ids) : null
  const selectedId = wantOn ? want : standIn ?? ids[0] ?? null
  const selected = tasks.find(t => t.id === selectedId) ?? null

  useEffect(() => {
    if (standIn) navigate({ projectId, ticketId: standIn }, { replace: true })
  }, [standIn, projectId, navigate])

  function selectProject(id: string) {
    if (id !== projectId) navigate({ projectId: id, ticketId: null })
  }

  function selectTicket(id: string) {
    navigate({ projectId, ticketId: id }, { replace: true })
  }

  // Select a ticket wherever it is: switch project if it is in another (its
  // board reveals it once loaded), else undo what hides it here. Pushes the URL.
  function revealTicket(id: string, pid: string | null = projectId) {
    if (pid === projectId) unhide(id)
    navigate({ projectId: pid, ticketId: id })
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
      <main className="flex flex-col md:flex-row flex-1 min-h-0 gap-2 p-2 overflow-y-auto md:overflow-hidden">
        <section aria-label="Projects" className="shrink-0 h-64 md:h-auto md:w-[220px]" onFocus={() => setFocus('sidebar')}>
          <ProjectSidebar
            projectId={projectId}
            sprintFilter={scope.sprint}
            onSelectProject={selectProject}
            onSelectSprint={selectSprint}
            focused={focus === 'sidebar'}
            onToast={pushToast}
          />
        </section>
        <section aria-label="Board" className="shrink-0 h-[60vh] md:h-auto md:w-[380px]" onFocus={() => setFocus('board')}>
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
          className="shrink-0 min-h-[60vh] md:shrink md:min-h-0 md:flex-1 min-w-0 rounded border overflow-hidden outline-none"
          style={{ borderColor: focus === 'detail' ? 'var(--ka-accent)' : tint('var(--ka-muted)', 40) }}
          onFocus={() => setFocus('detail')}
        >
          {selected ? (
            // A ticket that fails to render blanks only this panel; choosing
            // another ticket starts a fresh boundary.
            <ErrorBoundary key={selected.id} title="This ticket failed to show.">
              <TaskDetail
                task={selected}
                onClose={() => navigate({ projectId, ticketId: null }, { replace: true })}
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
      <StatusBar message={toasts[toasts.length - 1] ?? null} onDismiss={dismiss} prompt={boardKeys.prompt}>
        <SyncStatus />
      </StatusBar>
      {modal.open && projectId && (
        <TaskModal
          projectId={projectId}
          initialStatus={modal.task ? undefined : 'backlog'}
          task={modal.task}
          onClose={() => setModal({ open: false })}
          onSuccess={msg => pushToast(msg, 'success')}
        />
      )}
      {boardKeys.help && <KeyHelp onClose={boardKeys.closeHelp} />}
    </div>
  )
}
