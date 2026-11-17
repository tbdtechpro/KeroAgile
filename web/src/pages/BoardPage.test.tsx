import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { Project, Status, Task } from '../api/types'

vi.mock('../api/client', () => ({
  api: {
    listProjects: vi.fn(),
    listTasks: vi.fn(),
    getTask: vi.fn(),
    listSprints: vi.fn(),
    listArtifacts: vi.fn(),
    listUsers: vi.fn(),
    getSyncStatus: vi.fn(),
  },
  getCurrentUserId: () => 'demo',
}))

import { api } from '../api/client'
import BoardPage from './BoardPage'

const mocked = vi.mocked(api)
const counts = { backlog: 1, todo: 2, in_progress: 1, review: 0, done: 2 }
const proj = (id: string, name: string, extra: Partial<Project> = {}) =>
  ({ id, name, counts, open: 4, repo_path: '', sprint_mode: false, ...extra }) as Project
const t = (id: string, status: Status, title: string, extra: Partial<Task> = {}): Task =>
  ({
    id, project_id: 'DM', title, status, priority: 'medium', description: '', sprint_id: null,
    assignee_id: null, labels: null, blockers: null, blocking: null, branch: '', points: null,
    pr_number: null, pr_merged: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    ...extra,
  }) as Task

const tasks = [
  t('DM-001', 'done', 'Design the login page'),
  t('DM-002', 'todo', 'Write the guide', { assignee_id: 'claude', blockers: ['DM-003'] }),
  t('DM-003', 'backlog', 'Sketch the menu'),
  t('DM-004', 'in_progress', 'Wire the menu'),
  t('DM-005', 'done', 'Pick a font'),
  t('DM-006', 'todo', 'Add the footer'),
]

function setup(path: string) {
  window.history.replaceState({}, '', path)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <BoardPage />
    </QueryClientProvider>,
  )
}

const headings = () => screen.getAllByTestId('section-heading').map(h => h.textContent?.replace(/\s+/g, ' ').trim())
const rowIds = () => screen.getAllByTestId('board-row').map(r => r.getAttribute('data-id'))

beforeEach(() => {
  vi.resetAllMocks()
  mocked.listProjects.mockResolvedValue([proj('ZZ', 'Zeta'), proj('DM', 'Demo'), proj('AB', 'Beta')])
  mocked.listTasks.mockResolvedValue(tasks)
  mocked.getTask.mockImplementation(async id => tasks.find(x => x.id === id)!)
  mocked.listSprints.mockResolvedValue([])
  mocked.listArtifacts.mockResolvedValue([])
  mocked.listUsers.mockResolvedValue([])
  mocked.getSyncStatus.mockResolvedValue({ state: 'standalone' } as never)
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  window.history.replaceState({}, '', '/')
})

describe('BoardPage', () => {
  test('shows the sections in TUI order with their counts, Done collapsed', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    expect(headings()).toEqual(['◆ Backlog (1)', '◆ To Do (2)', '◆ In Progress (1)', '◆ Review (0)', '◆ Done (2)'])
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004'])
    expect(screen.getByText(/2 tasks\s+▸ collapsed/)).toBeInTheDocument()
    expect(mocked.listTasks).toHaveBeenCalledWith({ project_id: 'DM' })
  })

  test('the header shows the project name', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    expect(screen.getByTestId('header-title')).toHaveTextContent('Demo')
  })

  test('a row shows the blocked marker and the assignee', async () => {
    setup('/p/DM')
    const row = (await screen.findByText('Write the guide')).closest('[data-testid="board-row"]') as HTMLElement
    expect(within(row).getByText('⚠')).toBeInTheDocument()
    expect(within(row).getByText('@claude')).toBeInTheDocument()
    expect(within(row).getByText('DM-002')).toBeInTheDocument()
  })

  test('clicking a row shows that ticket in the detail panel and replaces the URL', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const before = window.history.length
    fireEvent.click(screen.getByText('Add the footer'))
    const detail = screen.getByTestId('detail-panel')
    await waitFor(() => expect(within(detail).getByText('Add the footer')).toBeInTheDocument())
    expect(window.location.pathname).toBe('/p/DM/DM-006')
    expect(window.history.length).toBe(before)
    const selected = screen.getAllByTestId('board-row').find(r => r.getAttribute('aria-current') === 'true')
    expect(selected?.getAttribute('data-id')).toBe('DM-006')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })

  test('the ticket in the URL is the one shown', async () => {
    setup('/p/DM/DM-004')
    const detail = await screen.findByTestId('detail-panel')
    await waitFor(() => expect(within(detail).getByText('Wire the menu')).toBeInTheDocument())
  })

  test('clicking a blocker in the detail panel opens that ticket, pushing its URL', async () => {
    setup('/p/DM/DM-002')
    const detail = await screen.findByTestId('detail-panel')
    await waitFor(() => expect(within(detail).getByText('Write the guide')).toBeInTheDocument())
    const before = window.history.length
    fireEvent.click(within(detail).getByText('DM-003'))
    await waitFor(() => expect(within(detail).getByText('Sketch the menu')).toBeInTheDocument())
    expect(window.location.pathname).toBe('/p/DM/DM-003')
    expect(window.history.length).toBe(before + 1)
  })

  test('clicking the collapsed Done line shows its rows', async () => {
    setup('/p/DM')
    fireEvent.click(await screen.findByText(/2 tasks\s+▸ collapsed/))
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004', 'DM-001', 'DM-005'])
  })

  test('the filter box narrows the list by ID, title or label', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    fireEvent.change(screen.getByLabelText('Filter tickets'), { target: { value: 'menu' } })
    expect(rowIds()).toEqual(['DM-003', 'DM-004'])
  })

  test('an unknown project in the URL falls back to the first by name, replacing the URL', async () => {
    setup('/p/QQ/QQ-001')
    const before = window.history.length
    await waitFor(() => expect(window.location.pathname).toBe('/p/AB'))
    expect(window.history.length).toBe(before)
    expect(screen.getByTestId('header-title')).toHaveTextContent('Beta')
  })

  test('choosing another project in the sidebar pushes its URL', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const before = window.history.length
    fireEvent.click(screen.getByText('Zeta'))
    await waitFor(() => expect(window.location.pathname).toBe('/p/ZZ'))
    expect(window.history.length).toBe(before + 1)
    expect(mocked.listTasks).toHaveBeenCalledWith({ project_id: 'ZZ' })
  })

  test('a failed ticket load shows the error and a Retry button, not an empty board', async () => {
    mocked.listTasks.mockRejectedValueOnce(new Error('server down'))
    setup('/p/DM')
    expect(await screen.findByText('server down')).toBeInTheDocument()
    expect(screen.queryAllByTestId('section-heading')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Write the guide')).toBeInTheDocument()
  })

  test('a failed project load shows the error and a Retry button', async () => {
    mocked.listProjects.mockRejectedValueOnce(new Error('no projects for you'))
    setup('/')
    expect(await screen.findByText('no projects for you')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(window.location.pathname).toBe('/p/AB'))
  })

  test('a frozen project shows its banner at the top of the board list', async () => {
    mocked.listProjects.mockResolvedValue([proj('DM', 'Demo', { sync_status: 'frozen', sync_origin: 'https://primary.example' })])
    setup('/p/DM')
    const board = await screen.findByTestId('board-list')
    expect(within(board).getByText(/Sharing of this project has been revoked/)).toBeInTheDocument()
  })

  test('the status bar shows the key hints', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    expect(screen.getByText(/j\/k next\/prev · m move/)).toBeInTheDocument()
  })
})
