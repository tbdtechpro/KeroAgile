import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Task } from './types'

vi.mock('./client', () => ({
  api: {
    moveTask: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    deleteTask: vi.fn(),
    addBlocker: vi.fn(),
    removeBlocker: vi.fn(),
    listTasks: vi.fn(),
    getTask: vi.fn(),
  },
}))

import { api } from './client'
import { useMoveTask, useAddBlocker, useTasks, useTask, useCreateTask, useUpdateTask, useDeleteTask } from './queries'

const mocked = vi.mocked(api)
const task = (id: string, status: Task['status']) => ({ id, project_id: 'DM', status, title: id }) as Task

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
  return { qc, wrapper }
}

beforeEach(() => vi.resetAllMocks())

describe('useMoveTask', () => {
  test('sets the status in cached lists and the ticket entry before the request resolves', async () => {
    const { qc, wrapper } = setup()
    qc.setQueryData(['tasks', { project_id: 'DM' }], [task('DM-001', 'todo'), task('DM-002', 'todo')])
    qc.setQueryData(['tasks', 'DM-001'], task('DM-001', 'todo'))
    mocked.moveTask.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useMoveTask(), { wrapper })
    act(() => { result.current.mutate({ id: 'DM-001', status: 'done' }) })
    await waitFor(() => {
      const list = qc.getQueryData<Task[]>(['tasks', { project_id: 'DM' }])!
      expect(list.map(t => t.status)).toEqual(['done', 'todo'])
    })
    expect(qc.getQueryData<Task>(['tasks', 'DM-001'])!.status).toBe('done')
  })

  test('a rejected request restores the previous lists', async () => {
    const { qc, wrapper } = setup()
    const before = [task('DM-001', 'todo')]
    qc.setQueryData(['tasks', { project_id: 'DM' }], before)
    qc.setQueryData(['tasks', 'DM-001'], task('DM-001', 'todo'))
    mocked.moveTask.mockRejectedValue(new Error('boom'))
    const { result } = renderHook(() => useMoveTask(), { wrapper })
    act(() => { result.current.mutate({ id: 'DM-001', status: 'done' }) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(qc.getQueryData<Task[]>(['tasks', { project_id: 'DM' }])).toEqual(before)
    expect(qc.getQueryData<Task>(['tasks', 'DM-001'])!.status).toBe('todo')
  })
})

describe('blocker changes', () => {
  test('useAddBlocker invalidates the project lists', async () => {
    const { qc, wrapper } = setup()
    qc.setQueryData(['tasks', { project_id: 'DM' }], [task('DM-001', 'todo')])
    mocked.addBlocker.mockResolvedValue({ status: 'ok' })
    const { result } = renderHook(() => useAddBlocker(), { wrapper })
    await act(async () => { await result.current.mutateAsync({ taskId: 'DM-001', blockerId: 'DM-002' }) })
    expect(qc.getQueryState(['tasks', { project_id: 'DM' }])!.isInvalidated).toBe(true)
  })
})

describe('ticket changes refresh the projects (their BOARD counts)', () => {
  test.each([
    ['move', () => useMoveTask(), { id: 'DM-001', status: 'done' }],
    ['create', () => useCreateTask(), { title: 'x', project_id: 'DM' }],
    ['update', () => useUpdateTask(), { id: 'DM-001', input: { title: 'x' } }],
    ['delete', () => useDeleteTask(), 'DM-001'],
  ] as const)('%s invalidates the project list', async (_name, hook, vars) => {
    const { qc, wrapper } = setup()
    qc.setQueryData(['projects'], [])
    mocked.moveTask.mockResolvedValue(task('DM-001', 'done'))
    mocked.createTask.mockResolvedValue(task('DM-002', 'backlog'))
    mocked.updateTask.mockResolvedValue(task('DM-001', 'todo'))
    mocked.deleteTask.mockResolvedValue(undefined)
    const { result } = renderHook(hook as () => { mutateAsync: (v: unknown) => Promise<unknown> }, { wrapper })
    await act(async () => { await result.current.mutateAsync(vars) })
    await waitFor(() => expect(qc.getQueryState(['projects'])!.isInvalidated).toBe(true))
  })
})

describe('polling', () => {
  test('useTasks polls every 15 s while the tab is visible', async () => {
    const { qc, wrapper } = setup()
    mocked.listTasks.mockResolvedValue([])
    renderHook(() => useTasks({ project_id: 'DM' }), { wrapper })
    const opts = qc.getQueryCache().find({ queryKey: ['tasks', { project_id: 'DM' }] })!.observers[0].options
    expect(opts.refetchInterval).toBe(15000)
    expect(opts.refetchIntervalInBackground).toBe(false)
    expect(opts.refetchOnWindowFocus).toBe(true)
  })
  test('useTask polls the same way', async () => {
    const { qc, wrapper } = setup()
    mocked.getTask.mockResolvedValue(task('DM-001', 'todo'))
    renderHook(() => useTask('DM-001'), { wrapper })
    const opts = qc.getQueryCache().find({ queryKey: ['tasks', 'DM-001'] })!.observers[0].options
    expect(opts.refetchInterval).toBe(15000)
    expect(opts.refetchIntervalInBackground).toBe(false)
  })
})
