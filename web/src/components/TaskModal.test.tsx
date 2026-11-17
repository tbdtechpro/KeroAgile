import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { Task } from '../api/types'
import { ConflictError, UnauthorizedError } from '../api/errors'
import { announceSignedIn } from '../api/session'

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

describe('TaskModal guards the text being typed', () => {
  const backdrop = () => screen.getByRole('dialog').parentElement!

  test('a drag that starts in the form and ends on the backdrop does not close it', () => {
    const { onClose } = setup()
    fireEvent.mouseDown(titleBox())
    fireEvent.mouseUp(backdrop())
    fireEvent.click(backdrop())
    expect(onClose).not.toHaveBeenCalled()
  })

  test('a click on the backdrop closes an untouched form', () => {
    const { onClose } = setup()
    fireEvent.mouseDown(backdrop())
    fireEvent.click(backdrop())
    expect(onClose).toHaveBeenCalled()
  })

  test('a click on the backdrop asks before dropping changes', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { onClose } = setup()
    fireEvent.change(titleBox(), { target: { value: 'Half typed' } })
    fireEvent.mouseDown(backdrop())
    fireEvent.click(backdrop())
    expect(ask).toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(titleBox()).toHaveValue('Half typed')
    ask.mockReturnValue(true)
    fireEvent.mouseDown(backdrop())
    fireEvent.click(backdrop())
    expect(onClose).toHaveBeenCalled()
    ask.mockRestore()
  })

  test('a blocker the server refuses loses its chip and the form says why', async () => {
    mocked.searchTasks.mockResolvedValue({ tasks: [{ id: 'DM-009', title: 'Later work', project_id: 'DM', status: 'todo' }] })
    mocked.addBlocker.mockRejectedValue(new Error('blocker would create a cycle'))
    setup()
    fireEvent.change(screen.getByPlaceholderText('Search tasks to add as blocker…'), { target: { value: 'later' } })
    fireEvent.mouseDown(await screen.findByText('Later work', {}, { timeout: 2000 }))
    expect(await screen.findByText(/Could not add DM-009 as a blocker: blocker would create a cycle/)).toBeInTheDocument()
    expect(screen.queryByText(/DM-009 Later work/)).not.toBeInTheDocument()
  })

  test('the boxes are read-only while Reload fetches', async () => {
    mocked.updateTask.mockRejectedValueOnce(new ConflictError('ticket changed since it was read'))
    let give: (t: Task) => void = () => {}
    mocked.getTask.mockReturnValue(new Promise(r => { give = r }))
    setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(titleBox()).toHaveAttribute('readonly'))
    expect(screen.getByPlaceholderText('Description')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Priority')).toBeDisabled()
    give({ ...ticket, updated_at: '2026-01-03T00:00:00Z' })
    await waitFor(() => expect(titleBox()).not.toHaveAttribute('readonly'))
    expect(titleBox()).toHaveValue('My new title')
  })

  test('"session ended" goes once the user signs in again, or edits', async () => {
    mocked.updateTask.mockRejectedValue(new UnauthorizedError('Your session ended; sign in again.'))
    setup()
    fireEvent.change(titleBox(), { target: { value: 'My new title' } })
    save()
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
    act(() => announceSignedIn())
    expect(screen.queryByText(/Your session ended/)).not.toBeInTheDocument()

    save()
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
    fireEvent.change(titleBox(), { target: { value: 'My newer title' } })
    expect(screen.queryByText(/Your session ended/)).not.toBeInTheDocument()
  })
})
