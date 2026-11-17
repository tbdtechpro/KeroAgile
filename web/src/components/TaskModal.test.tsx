import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { Task } from '../api/types'
import { ConflictError } from '../api/errors'

vi.mock('../api/client', () => ({
  api: {
    updateTask: vi.fn(),
    createTask: vi.fn(),
    getTask: vi.fn(),
    listUsers: vi.fn(),
    listSprints: vi.fn(),
    searchTasks: vi.fn(),
    addBlocker: vi.fn(),
    removeBlocker: vi.fn(),
  },
}))

import { api } from '../api/client'
import TaskModal from './TaskModal'

const mocked = vi.mocked(api)

const ticket: Task = {
  id: 'DM-001', project_id: 'DM', title: 'Write the guide', description: 'First draft', status: 'todo',
  priority: 'medium', sprint_id: null, assignee_id: 'demo', labels: ['docs'], blockers: null, blocking: null,
  branch: '', points: 3, pr_number: null, pr_merged: false,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00.5Z',
}

function setup(task: Task = ticket) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const onClose = vi.fn()
  const onSuccess = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <TaskModal projectId="DM" task={task} onClose={onClose} onSuccess={onSuccess} />
    </QueryClientProvider>,
  )
  return { onClose, onSuccess }
}

const titleBox = () => screen.getByPlaceholderText('Title *')
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

beforeEach(() => {
  vi.resetAllMocks()
  mocked.listUsers.mockResolvedValue([
    { id: 'demo', display_name: 'Demo User', is_agent: false },
    { id: 'helper', display_name: 'Helper', is_agent: true },
  ])
  mocked.listSprints.mockResolvedValue([])
  mocked.updateTask.mockImplementation(async (id, input) => ({ ...ticket, id, ...(input as Partial<Task>) }))
})

describe('TaskModal editing a ticket', () => {
  test('Escape from outside the form (the sign-in overlay above it) does not close it', () => {
    const { onClose } = setup()
    const overlay = document.createElement('div')
    overlay.setAttribute('role', 'dialog')
    const field = document.createElement('input')
    overlay.appendChild(field)
    document.body.appendChild(overlay)
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    overlay.remove()
    fireEvent.keyDown(titleBox(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  test('editing only the title sends the title and the updated_at it opened with', async () => {
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'Write the user guide' } })
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocked.updateTask).toHaveBeenCalledWith('DM-001', {
      title: 'Write the user guide',
      expected_updated_at: '2026-01-02T00:00:00.5Z',
    })
  })

  test('clearing the assignee sends assignee_id null', async () => {
    const { onClose } = setup()
    const assignee = await screen.findByRole('combobox', { name: 'Assignee' })
    await screen.findByRole('option', { name: 'Demo User' })
    expect(assignee).toHaveValue('demo')
    fireEvent.change(assignee, { target: { value: '' } })
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocked.updateTask).toHaveBeenCalledWith('DM-001', {
      assignee_id: null,
      expected_updated_at: '2026-01-02T00:00:00.5Z',
    })
  })

  test('saving with nothing changed closes without a request', async () => {
    const { onClose } = setup()
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocked.updateTask).not.toHaveBeenCalled()
  })

  test('a conflict keeps the form open with the typed title and says the ticket changed', async () => {
    mocked.updateTask.mockRejectedValue(new ConflictError('ticket changed since it was read'))
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    expect(await screen.findByText('This ticket changed since you opened it.')).toBeInTheDocument()
    expect(titleBox()).toHaveValue('My new title')
    expect(screen.getByText('Edit DM-001')).toBeInTheDocument()
    const notice = screen.getByRole('alert')
    expect(within(notice).getByRole('button', { name: 'Reload' })).toBeInTheDocument()
    expect(within(notice).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('Reload takes the server values, keeps the user edits and saves against the new updated_at', async () => {
    mocked.updateTask.mockRejectedValueOnce(new ConflictError('ticket changed since it was read'))
    mocked.getTask.mockResolvedValue({
      ...ticket, description: 'Edited elsewhere', priority: 'high', updated_at: '2026-01-03T00:00:00Z',
    })
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }))

    await waitFor(() => expect(screen.getByPlaceholderText('Description')).toHaveValue('Edited elsewhere'))
    expect(titleBox()).toHaveValue('My new title')
    expect(screen.queryByText('This ticket changed since you opened it.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Also changed meanwhile/)).not.toBeInTheDocument()

    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocked.updateTask).toHaveBeenLastCalledWith('DM-001', {
      title: 'My new title',
      expected_updated_at: '2026-01-03T00:00:00Z',
    })
  })

  test('Reload names the fields both sides changed and keeps the typed text', async () => {
    mocked.updateTask.mockRejectedValueOnce(new ConflictError('ticket changed since it was read'))
    mocked.getTask.mockResolvedValue({
      ...ticket, title: 'Their title', labels: ['other'], updated_at: '2026-01-03T00:00:00Z',
    })
    setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    fireEvent.change(screen.getByPlaceholderText('bug, frontend, …'), { target: { value: 'docs, web' } })
    save()
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }))

    expect(await screen.findByText('Also changed meanwhile: title, labels — your text is kept.')).toBeInTheDocument()
    expect(titleBox()).toHaveValue('My new title')
    expect(screen.getByPlaceholderText('bug, frontend, …')).toHaveValue('docs, web')
  })

  test('Cancel on a conflict closes the form', async () => {
    mocked.updateTask.mockRejectedValue(new ConflictError('ticket changed since it was read'))
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    await screen.findByText('This ticket changed since you opened it.')
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })

  test('another failure keeps the form open and says why', async () => {
    mocked.updateTask.mockRejectedValue(new Error('sprint belongs to another project'))
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    expect(await screen.findByText(/sprint belongs to another project/)).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})
