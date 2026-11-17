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

const props = { onEdit: vi.fn(), onToast: vi.fn(), onOpenTicket: vi.fn() }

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
  test('there is no close button: the panel always shows a ticket', async () => {
    setup(t('DM-001'))
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  })

  test('a blocker chip is a button the keyboard reaches; its x says what happened', async () => {
    const full = t('DM-002', {
      blockers: ['DM-003'],
      blocker_details: [{ id: 'DM-003', title: 'Sketch the menu', project_id: 'DM', status: 'todo' }],
    })
    mocked.getTask.mockResolvedValue(full)
    mocked.removeBlocker.mockResolvedValueOnce({ status: 'ok' })
    setup(t('DM-002'))
    const chip = await screen.findByRole('button', { name: /^DM-003 Sketch the menu/ })
    chip.focus()
    expect(document.activeElement).toBe(chip)
    fireEvent.click(screen.getByRole('button', { name: 'Remove blocker DM-003' }))
    await waitFor(() => expect(props.onToast).toHaveBeenCalledWith('DM-002 is no longer blocked by DM-003', 'success'))
    expect(props.onOpenTicket).not.toHaveBeenCalled()

    mocked.removeBlocker.mockRejectedValueOnce(new Error('not allowed on a synced project'))
    fireEvent.click(screen.getByRole('button', { name: 'Remove blocker DM-003' }))
    await waitFor(() =>
      expect(props.onToast).toHaveBeenCalledWith('Could not remove the blocker DM-003: not allowed on a synced project', 'error'),
    )
  })
})

describe('TaskDetail reading surface', () => {
  test('a chip built from the list copy takes its project from the ID prefix', async () => {
    mocked.getTask.mockImplementation(async id => t(id, { blockers: ['OT-004'] }))
    setup(t('DM-001', { blockers: ['OT-004'] }))
    fireEvent.click(await screen.findByText('OT-004'))
    expect(props.onOpenTicket).toHaveBeenCalledWith('OT', 'OT-004')
  })

  test('renders the description as markdown', async () => {
    setup(t('DM-001', { description: '**strong words**' }))
    expect((await screen.findByText('strong words')).tagName).toBe('STRONG')
  })

  const file = (extra: object) => ({
    id: 5, project_id: 'DM', task_id: 'DM-001', kind: 'screenshot', name: 'shot.png', media_type: 'image/png',
    sha256: 'a'.repeat(64), size: 2048, origin: 'attach', created_at: '2026-01-01T00:00:00Z', where: 'here', ...extra,
  })

  test('an image loads lazily as a thumbnail; click opens a modal viewer closed by Escape', async () => {
    mocked.artifactURL.mockResolvedValue({ url: '/api/artifacts/5/content?exp=1&sig=x', expires_at: '' } as never)
    mocked.getTask.mockImplementation(async id => t(id, { artifacts: [file({})] as never }))
    setup(t('DM-001'))
    const thumb = await screen.findByAltText('shot.png')
    fireEvent.click(thumb)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('audio and video get inline players with metadata preload', async () => {
    mocked.artifactURL.mockResolvedValue({ url: '/u?exp=1&sig=x', expires_at: '' } as never)
    mocked.getTask.mockImplementation(async id => t(id, {
      artifacts: [file({ id: 6, name: 'a.mp3', media_type: 'audio/mpeg', kind: 'audio' }), file({ id: 7, name: 'v.mp4', media_type: 'video/mp4', kind: 'video' })] as never,
    }))
    const { container } = render(<div />)
    container.remove()
    setup(t('DM-001'))
    await waitFor(() => expect(document.querySelector('audio')).not.toBeNull())
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull())
    expect(document.querySelector('audio')!.getAttribute('preload')).toBe('metadata')
    expect(document.querySelector('video')!.getAttribute('preload')).toBe('metadata')
  })

  test('an unavailable file shows name, size and "not available", with no player or request', async () => {
    mocked.getTask.mockImplementation(async id => t(id, {
      artifacts: [file({ id: 8, name: 'gone.mp4', media_type: 'video/mp4', where: 'unavailable' })] as never,
    }))
    setup(t('DM-001'))
    expect(await screen.findByText('gone.mp4')).toBeInTheDocument()
    expect(screen.getByText(/not available/i)).toBeInTheDocument()
    expect(document.querySelector('video')).toBeNull()
    expect(mocked.artifactURL).not.toHaveBeenCalled()
  })
})
