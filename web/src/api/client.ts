import type { Artifact, Note, Task, TaskSummary, Project, User, Sprint, SprintSummary, CreateTaskInput, UpdateTaskInput, Secondary } from './types'
import { ApiError, ConflictError, UnauthorizedError } from './errors'
import { announceSignedIn } from './session'

const TOKEN_KEY = 'keroagile_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
  announceSignedIn()
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export function getCurrentUserId(): string | null {
  const token = getToken()
  if (!token) return null
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return (payload.sub as string) ?? null
  } catch {
    return null
  }
}

let onUnauthorized: () => void = () => {}

// Called on a 401 from any route except login. The app shows its login page.
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401) {
    if (path === '/api/auth/login') throw new UnauthorizedError('Wrong user or password')
    // Only the session this request was sent with has ended: a request that
    // was on its way while the user signed in again leaves the new one alone.
    if (getToken() === token) {
      clearToken()
      onUnauthorized()
    }
    throw new UnauthorizedError('Your session ended; sign in again.')
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }))
    const message = err.error ?? res.statusText
    if (res.status === 409) throw new ConflictError(message)
    throw new ApiError(res.status, message)
  }

  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  // Auth
  login(userId: string, password: string): Promise<{ token: string }> {
    return request('POST', '/api/auth/login', { user_id: userId, password })
  },

  // Projects
  listProjects(): Promise<Project[]> {
    return request('GET', '/api/projects')
  },
  createProject(id: string, name: string, repoPath?: string): Promise<Project> {
    return request('POST', '/api/projects', { id, name, repo_path: repoPath })
  },

  // Tasks
  listTasks(params?: { project_id?: string; status?: string; assignee_id?: string; sprint_id?: number }): Promise<Task[]> {
    const qs = new URLSearchParams()
    if (params?.project_id) qs.set('project_id', params.project_id)
    if (params?.status) qs.set('status', params.status)
    if (params?.assignee_id) qs.set('assignee_id', params.assignee_id)
    if (params?.sprint_id) qs.set('sprint_id', String(params.sprint_id))
    return request('GET', `/api/tasks?${qs}`)
  },
  getTask(id: string): Promise<Task> {
    return request('GET', `/api/tasks/${id}`)
  },
  createTask(input: CreateTaskInput): Promise<Task> {
    return request('POST', '/api/tasks', input)
  },
  updateTask(id: string, input: UpdateTaskInput): Promise<Task> {
    return request('PATCH', `/api/tasks/${id}`, input)
  },
  moveTask(id: string, status: string): Promise<Task> {
    return request('PATCH', `/api/tasks/${id}`, { status })
  },
  deleteTask(id: string): Promise<void> {
    return request('DELETE', `/api/tasks/${id}`)
  },

  searchTasks(q: string, hintProjectId?: string): Promise<{ tasks: TaskSummary[] }> {
    const qs = new URLSearchParams({ q, limit: '20' })
    if (hintProjectId) qs.set('hint_project_id', hintProjectId)
    return request('GET', `/api/search/tasks?${qs}`)
  },

  addBlocker(taskId: string, blockerId: string): Promise<{ status: string }> {
    return request('POST', `/api/tasks/${taskId}/blockers`, { blocker_id: blockerId })
  },

  removeBlocker(taskId: string, blockerId: string): Promise<{ status: string }> {
    return request('DELETE', `/api/tasks/${taskId}/blockers/${blockerId}`)
  },

  addNote(taskId: string, body: string): Promise<Note> {
    return request('POST', `/api/tasks/${taskId}/notes`, { body })
  },

  listArtifacts(projectId: string, unfiled: boolean): Promise<Artifact[]> {
    return request('GET', `/api/projects/${projectId}/artifacts${unfiled ? '?unfiled=1' : ''}`)
  },
  // A link to one file, good for a few minutes, that a browser can load
  // without the login header.
  artifactURL(id: number): Promise<{ url: string }> {
    return request('POST', `/api/artifacts/${id}/url`)
  },

  // Users
  listUsers(): Promise<User[]> {
    return request('GET', '/api/users')
  },

  // Sprints
  listSprints(projectId?: string): Promise<SprintSummary[]> {
    const qs = projectId ? `?project_id=${projectId}` : ''
    return request('GET', `/api/sprints${qs}`)
  },
  getSprint(id: number): Promise<Sprint> {
    return request('GET', `/api/sprints/${id}`)
  },
  createSprint(name: string, projectId: string, startDate?: string, endDate?: string): Promise<Sprint> {
    return request('POST', '/api/sprints', { name, project_id: projectId, start_date: startDate, end_date: endDate })
  },

  // Secondary-side sync
  getSyncStatus(): Promise<{ state: 'online' | 'reconnecting' | 'offline' | 'standalone' }> {
    return request('GET', '/api/sync/status')
  },
  addSyncedProject(primaryUrl: string, apiToken: string, projectId: string): Promise<{ project_id: string; note: string }> {
    return request('POST', '/api/sync/join', { primary_url: primaryUrl, api_token: apiToken, project_id: projectId })
  },

  // Sync — primary mode management
  syncListSecondaries(): Promise<Secondary[]> {
    return request('GET', '/api/sync/secondaries')
  },
  syncAddSecondary(id: string, displayName: string): Promise<{ id: string; token: string }> {
    return request('POST', '/api/sync/secondaries', { id, display_name: displayName })
  },
  syncRevokeSecondary(id: string): Promise<void> {
    return request('DELETE', `/api/sync/secondaries/${id}`)
  },
  async syncListGrants(secondaryId: string): Promise<string[]> {
    const r = await request<{ project_ids: string[] | null }>('GET', `/api/sync/secondaries/${secondaryId}/grants`)
    return r.project_ids ?? []
  },
  syncGrantProject(secondaryId: string, projectId: string): Promise<void> {
    return request('PUT', `/api/sync/grants/${secondaryId}/${projectId}`)
  },
  syncRevokeGrant(secondaryId: string, projectId: string): Promise<void> {
    return request('DELETE', `/api/sync/grants/${secondaryId}/${projectId}`)
  },
}
