import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import type { Task } from '../api/types'

vi.mock('../api/client', () => ({
  api: {
    getTask: vi.fn(),
    moveTask: vi.fn(),
    deleteTask: vi.fn(),
    addNote: vi.fn(),
    removeBlocker: vi.fn(),
    listSprints: vi.fn(),
    artifactURL: vi.fn(),
  },
}))

import { api } from '../api/client'
import TaskDetail from './TaskDetail'

const mocked = vi.mocked(api)

const t = (id: string, extra: Partial<Task> = {}): Task => ({
  id, project_id: 'DM', title: `Title of ${id}`, description: '', status: 'todo', priority: 'medium',
  sprint_id: null, assignee_id: null, labels: null, blockers: null, blocking: null, branch: '', points: null,
  pr_number: null, pr_merged: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  ...extra,
})

const props = { onClose: vi.fn(), onEdit: vi.fn(), onToast: vi.fn(), onOpenTicket: vi.fn() }

function setup(task: Task) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrap = (ui: ReactElement) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
  const r = render(wrap(<TaskDetail task={task} {...props} />))
  return { qc, rerender: (next: Task) => r.rerender(wrap(<TaskDetail task={next} {...props} />)) }
}

beforeEach(() => {
  vi.resetAllMocks()
  mocked.getTask.mockImplementation(async id => t(id))
  mocked.listSprints.mockResolvedValue([
    { sprint: { id: 7, project_id: 'DM', name: 'Sprint seven', start_date: null, end_date: null, status: 'active' }, task_count: 1 },
  ])
})

describe('TaskDetail', () => {
  test('shows the list copy at once, then the full ticket with its notes', async () => {
    let resolve: (t: Task) => void = () => {}
    mocked.getTask.mockReturnValue(new Promise(r => { resolve = r }))
    setup(t('DM-001', { title: 'Write the guide' }))
    expect(screen.getByText('Write the guide')).toBeInTheDocument()
    resolve(t('DM-001', {
      title: 'Write the guide',
      notes: [{ id: 1, task_id: 'DM-001', author_id: 'demo', body: 'Started on the outline', created_at: '2026-01-02T00:00:00Z' }],
    }))
    expect(await screen.findByText('Started on the outline')).toBeInTheDocument()
    expect(mocked.getTask).toHaveBeenCalledWith('DM-001')
  })

  test('the top line shows the ID, status, priority, assignee, sprint, branch and PR', async () => {
    const ticket = t('DM-001', {
      status: 'in_progress', priority: 'high', assignee_id: 'demo', sprint_id: 7,
      branch: 'feat/guide', pr_number: 12, labels: ['docs', 'web'],
    })
    mocked.getTask.mockResolvedValue(ticket)
    setup(ticket)
    expect(screen.getByText('DM-001')).toBeInTheDocument()
    const status = screen.getByRole('combobox', { name: 'Status' })
    expect(status).toHaveValue('in_progress')
    expect(screen.getByRole('option', { name: 'In Progress' })).toBeInTheDocument()
    expect(screen.getByText('high')).toBeInTheDocument()
    expect(screen.getByText('@demo')).toBeInTheDocument()
    expect(await screen.findByText('Sprint seven')).toBeInTheDocument()
    expect(screen.getByText('feat/guide')).toBeInTheDocument()
    expect(screen.getByText(/PR #12/)).toBeInTheDocument()
    expect(screen.getByText('docs')).toBeInTheDocument()
  })

  test('choosing a status moves the ticket', async () => {
    mocked.moveTask.mockResolvedValue(t('DM-001', { status: 'done' }))
    setup(t('DM-001'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'done' } })
    await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-001', 'done'))
  })

  test('Blocked by and Blocking come from the full ticket and open the ticket clicked', async () => {
    mocked.getTask.mockResolvedValue(t('DM-002', {
      blockers: ['DM-003'], blocking: ['XY-004'],
      blocker_details: [{ id: 'DM-003', title: 'Sketch the menu', project_id: 'DM', status: 'todo' }],
      blocking_details: [{ id: 'XY-004', title: 'Ship it', project_id: 'XY', status: 'backlog' }],
    }))
    setup(t('DM-002'))
    fireEvent.click(await screen.findByText('Sketch the menu'))
    expect(props.onOpenTicket).toHaveBeenCalledWith('DM', 'DM-003')
    fireEvent.click(screen.getByText('Ship it'))
    expect(props.onOpenTicket).toHaveBeenCalledWith('XY', 'XY-004')
  })

  test('the note box adds a note on Enter, a newline with Shift+Enter, and clears when saved', async () => {
    mocked.addNote.mockResolvedValue({ id: 2, task_id: 'DM-001', body: 'Done the outline', created_at: '2026-01-02T00:00:00Z' })
    setup(t('DM-001'))
    const box = document.getElementById('note-box') as HTMLTextAreaElement
    expect(box).not.toBeNull()
    fireEvent.change(box, { target: { value: 'Done the outline' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(mocked.addNote).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(mocked.addNote).toHaveBeenCalledWith('DM-001', 'Done the outline'))
    await waitFor(() => expect(box).toHaveValue(''))
  })

  test('the Add note button saves the note', async () => {
    mocked.addNote.mockResolvedValue({ id: 2, task_id: 'DM-001', body: 'x', created_at: '2026-01-02T00:00:00Z' })
    setup(t('DM-001'))
    fireEvent.change(document.getElementById('note-box')!, { target: { value: 'Second thoughts' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(mocked.addNote).toHaveBeenCalledWith('DM-001', 'Second thoughts'))
  })

  test('the copy button copies the ID', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    setup(t('DM-001'))
    fireEvent.click(screen.getByRole('button', { name: 'Copy DM-001' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('DM-001'))
    expect(props.onToast).toHaveBeenCalledWith('Copied DM-001', 'success')
  })

  test('arming delete on one ticket does not arm it on the next', async () => {
    const { rerender } = setup(t('DM-001'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete task' }))
    expect(screen.getByRole('button', { name: 'Confirm delete DM-001' })).toBeInTheDocument()
    rerender(t('DM-002'))
    expect(screen.queryByRole('button', { name: /Confirm delete/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete task' })).toBeInTheDocument()
    expect(mocked.deleteTask).not.toHaveBeenCalled()
  })
})
