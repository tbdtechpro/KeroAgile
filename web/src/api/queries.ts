import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { CreateTaskInput, Task, UpdateTaskInput } from './types'

// How often an open board or ticket asks for changes made elsewhere (agents,
// the terminal UI). Paused while the tab is hidden; a refetch also runs on focus.
const POLL_MS = 15_000
const livePolling = {
  refetchInterval: POLL_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
} as const

export const keys = {
  projects: () => ['projects'] as const,
  tasks: (params?: object) => ['tasks', params] as const,
  task: (id: string) => ['tasks', id] as const,
  users: () => ['users'] as const,
  sprints: (projectId?: string) => ['sprints', projectId] as const,
}

// A ticket change also changes its project's counts (BOARD, open tickets).
function refreshTickets(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['tasks'] }),
    qc.invalidateQueries({ queryKey: keys.projects() }),
  ])
}

export function useProjects() {
  return useQuery({ queryKey: keys.projects(), queryFn: api.listProjects })
}

export function useTasks(params?: { project_id?: string; status?: string; assignee_id?: string; sprint_id?: number }) {
  return useQuery({
    queryKey: keys.tasks(params),
    queryFn: () => api.listTasks(params),
    enabled: !!params?.project_id,
    ...livePolling,
  })
}

export function useTask(id: string) {
  return useQuery({ queryKey: keys.task(id), queryFn: () => api.getTask(id), enabled: !!id, ...livePolling })
}

export function useUsers() {
  return useQuery({ queryKey: keys.users(), queryFn: api.listUsers })
}

export function useSprints(projectId?: string) {
  return useQuery({
    queryKey: keys.sprints(projectId),
    queryFn: () => api.listSprints(projectId),
  })
}

export function useCreateSprint(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => api.createSprint(name, projectId),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.sprints(projectId) }),
  })
}

export function useCreateTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateTaskInput) => api.createTask(input),
    onSuccess: () => refreshTickets(qc),
  })
}

export function useUpdateTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTaskInput }) => api.updateTask(id, input),
    onSuccess: () => refreshTickets(qc),
  })
}

export function useMoveTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.moveTask(id, status),
    onMutate: async ({ id, status }) => {
      // Stop in-flight fetches from overwriting the optimistic value.
      await qc.cancelQueries({ queryKey: ['tasks'] })
      const previous = qc.getQueriesData({ queryKey: ['tasks'] })
      // Cached lists (arrays of tasks) and single-ticket entries (a Task) both
      // live under ['tasks', ...]; update both, leave anything else alone.
      qc.setQueriesData({ queryKey: ['tasks'] }, (old: unknown) => {
        if (Array.isArray(old)) {
          return old.map(t => (t && t.id === id ? { ...t, status } : t))
        }
        if (old && typeof old === 'object' && (old as Task).id === id) {
          return { ...(old as Task), status }
        }
        return old
      })
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      ctx?.previous.forEach(([key, data]) => qc.setQueryData(key, data))
    },
    onSettled: () => refreshTickets(qc),
  })
}

export function useDeleteTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteTask(id),
    // Take the ticket off every cached list at once, so the board selects its
    // neighbour without waiting for the refetch; the ticket itself is not
    // asked for again (it is gone).
    onSuccess: (_void, id) => {
      qc.setQueriesData({ queryKey: ['tasks'] }, (old: unknown) =>
        Array.isArray(old) ? old.filter(t => !(t && t.id === id)) : old,
      )
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['tasks'], predicate: q => q.queryKey[1] !== id }),
        qc.invalidateQueries({ queryKey: keys.projects() }),
      ])
    },
  })
}

export function useAddBlocker() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, blockerId }: { taskId: string; blockerId: string }) =>
      api.addBlocker(taskId, blockerId),
    // Lists show blocker marks too, so refresh every cached ticket and list.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })
}

export function useRemoveBlocker() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, blockerId }: { taskId: string; blockerId: string }) =>
      api.removeBlocker(taskId, blockerId),
    // Lists show blocker marks too, so refresh every cached ticket and list.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })
}

export function useAddNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, body }: { taskId: string; body: string }) => api.addNote(taskId, body),
    onSuccess: (_note, { taskId }) => qc.invalidateQueries({ queryKey: keys.task(taskId) }),
  })
}

export function useUnfiledArtifacts(projectId: string | null) {
  return useQuery({
    queryKey: ['artifacts', projectId, 'unfiled'],
    queryFn: () => api.listArtifacts(projectId!, true),
    enabled: !!projectId,
  })
}
