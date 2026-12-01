import { afterEach, describe, expect, test, vi } from 'vitest'
import { api, setUnauthorizedHandler } from './client'
import { ConflictError, UnauthorizedError } from './errors'
import type { Project, Task } from './types'
import projects from './fixtures/projects.json'
import task from './fixtures/task.json'
import tasks from './fixtures/tasks.json'
import grants from './fixtures/grants.json'
import conflict from './fixtures/patch-conflict.json'
import loginFailed from './fixtures/login-failed.json'

function mockFetch(status: number, body: unknown) {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', f)
  return f
}

afterEach(() => {
  vi.unstubAllGlobals()
  setUnauthorizedHandler(() => {})
  localStorage.clear()
})

describe('fixtures decode into the client types', () => {
  test('projects carry counts and open', async () => {
    mockFetch(200, projects)
    const rows: Project[] = await api.listProjects()
    expect(typeof rows[0].counts.backlog).toBe('number')
    expect(rows[0].open).toBe(4)
  })
  test('one ticket carries its records', async () => {
    mockFetch(200, task)
    const t: Task = await api.getTask('DM-002')
    expect(t.notes?.[0].body).toBeTruthy()
    expect(t.links?.[0].ref).toBe('abc1234def')
    expect(t.links?.[0].url).toBeUndefined() // optional: no URL without a known host
    expect(t.artifacts?.[0].where).toBe('here')
    expect(t.blocker_details?.[0].id).toBe('DM-003')
  })
  test('listings may hold null blockers and labels', async () => {
    mockFetch(200, tasks)
    const rows = await api.listTasks({ project_id: 'DM' })
    expect(rows[0].labels).toBeNull()
    expect(rows[0].blockers).toBeNull()
  })
  test('grants are unwrapped to a list of project ids', async () => {
    mockFetch(200, grants)
    expect(await api.syncListGrants('sec')).toEqual(['DM'])
  })
})

describe('errors', () => {
  test('a 409 throws ConflictError with the server message', async () => {
    mockFetch(409, conflict)
    const err = await api.updateTask('DM-002', { title: 'x' }).catch(e => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect(err.status).toBe(409)
    expect(err.message).toBe(conflict.error)
  })
  test('a 401 calls the handler and does not reload', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockFetch(401, { error: 'unauthorized' })
    const err = await api.listProjects().catch(e => e)
    expect(err).toBeInstanceOf(UnauthorizedError)
    expect(handler).toHaveBeenCalledTimes(1)
  })
  test('a failed login says so and does not call the handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    mockFetch(401, loginFailed)
    const err = await api.login('u', 'p').catch(e => e)
    expect(err).toBeInstanceOf(UnauthorizedError)
    expect(err.message).toBe('Wrong user or password')
    expect(handler).not.toHaveBeenCalled()
  })
})
