import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createEvent, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { Project, SprintSummary, Status, Task } from '../api/types'

// A ticket whose detail fails to render, to check that it blanks only the detail.
const bad = vi.hoisted(() => ({ id: null as string | null }))
vi.mock('../components/TaskDetail', async importOriginal => {
  const Real = (await importOriginal<typeof import('../components/TaskDetail')>()).default
  return {
    default: (props: ComponentProps<typeof Real>) => {
      if (props.task.id === bad.id) throw new Error('cannot show this ticket')
      return <Real {...props} />
    },
  }
})

vi.mock('../api/client', () => ({
  api: {
    listProjects: vi.fn(),
    listTasks: vi.fn(),
    getTask: vi.fn(),
    listSprints: vi.fn(),
    listArtifacts: vi.fn(),
    listUsers: vi.fn(),
    getSyncStatus: vi.fn(),
    moveTask: vi.fn(),
    deleteTask: vi.fn(),
    updateTask: vi.fn(),
    createTask: vi.fn(),
    searchTasks: vi.fn(),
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
  t('DM-002', 'todo', 'Write the guide', { assignee_id: 'claude', blockers: ['DM-003', 'DM-008'] }),
  t('DM-003', 'backlog', 'Sketch the menu'),
  t('DM-004', 'in_progress', 'Wire the menu'),
  t('DM-005', 'done', 'Pick a font'),
  t('DM-006', 'todo', 'Add the footer', { sprint_id: 7 }),
  t('DM-007', 'done', 'Choose colours'),
  t('DM-008', 'done', 'Draw the logo'),
]
const sprint7: SprintSummary = {
  sprint: { id: 7, project_id: 'DM', name: 'Sprint seven', start_date: null, end_date: null, status: 'active' },
  task_count: 1,
}

function setup(path: string) {
  window.history.replaceState({}, '', path)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return { qc, ...render(
    <QueryClientProvider client={qc}>
      <BoardPage />
    </QueryClientProvider>,
  ) }
}

const selectedId = () =>
  screen.getAllByTestId('board-row').find(r => r.getAttribute('aria-current') === 'true')?.getAttribute('data-id')
const collapsed = /4 tasks\s+▸ collapsed\s+\[z\] expand/

function popTo(path: string) {
  act(() => {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

const headings = () => screen.getAllByTestId('section-heading').map(h => h.textContent?.replace(/\s+/g, ' ').trim())
const rowIds = () => screen.getAllByTestId('board-row').map(r => r.getAttribute('data-id'))

beforeEach(() => {
  vi.resetAllMocks()
  mocked.listProjects.mockResolvedValue([proj('ZZ', 'Zeta'), proj('DM', 'Demo'), proj('AB', 'Beta')])
  mocked.listTasks.mockResolvedValue(tasks)
  mocked.getTask.mockImplementation(async id => tasks.find(x => x.id === id)!)
  mocked.listSprints.mockResolvedValue([sprint7])
  bad.id = null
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
    expect(headings()).toEqual(['◆ Backlog (1)', '◆ Todo (2)', '◆ In Progress (1)', '◆ Review (0)', '◆ Done (4)'])
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004'])
    expect(screen.getByText(collapsed)).toBeInTheDocument()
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
    fireEvent.click(await screen.findByText(collapsed))
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004', 'DM-001', 'DM-005', 'DM-007', 'DM-008'])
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

  test('j and k in the sidebar replace the URL; a click pushes it', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const sidebar = screen.getByTestId('project-sidebar')
    const before = window.history.length
    fireEvent.keyDown(sidebar, { key: 'j' })
    await waitFor(() => expect(window.location.pathname).toBe('/p/ZZ'))
    fireEvent.keyDown(sidebar, { key: 'k' })
    await waitFor(() => expect(window.location.pathname).toBe('/p/DM'))
    expect(window.history.length).toBe(before)
    fireEvent.click(screen.getByText('Beta'))
    await waitFor(() => expect(window.location.pathname).toBe('/p/AB'))
    expect(window.history.length).toBe(before + 1)
  })

  test('the BOARD counts are the board\'s own, and follow a move', async () => {
    setup('/p/DM/DM-004')
    await waitFor(() => expect(selectedId()).toBe('DM-004'))
    const sidebar = screen.getByTestId('project-sidebar')
    const count = (label: string) => within(sidebar).getByText(label, { selector: 'span' }).nextElementSibling?.textContent
    // The project list said 2 done; the board holds 4.
    expect(count('Done')).toBe('4')
    expect(count('In Progress')).toBe('1')
    const loads = mocked.listProjects.mock.calls.length
    const moved = tasks.map(x => (x.id === 'DM-004' ? { ...x, status: 'review' as Status } : x))
    mocked.moveTask.mockResolvedValue(moved.find(x => x.id === 'DM-004')!)
    mocked.listTasks.mockResolvedValue(moved)
    fireEvent.keyDown(screen.getByTestId('board-list'), { key: 'm' })
    await waitFor(() => expect(count('Review')).toBe('1'))
    expect(count('In Progress')).toBe('0')
    await waitFor(() => expect(mocked.listProjects.mock.calls.length).toBeGreaterThan(loads))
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

  test('the status bar shows the TUI-style key hints', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    expect(within(screen.getByTestId('status-bar')).getByText(/\[n\]ew\s+\[e\]dit\s+\[m\]ove/)).toBeInTheDocument()
  })

  describe('a ticket that is not on show is revealed', () => {
    test('a link to a ticket in collapsed Done expands Done and highlights its row', async () => {
      setup('/p/DM/DM-005')
      await waitFor(() => expect(selectedId()).toBe('DM-005'))
      expect(screen.queryByText(collapsed)).not.toBeInTheDocument()
      expect(within(screen.getByTestId('detail-panel')).getByText('Pick a font')).toBeInTheDocument()
    })

    test('a ticket outside the sprint filter resets the filter to all, keeping the chosen sprint', async () => {
      setup('/p/DM')
      await screen.findByText('Write the guide')
      fireEvent.keyDown(screen.getByTestId('project-sidebar'), { key: 'Enter' })
      fireEvent.click(await screen.findByText('Sprint seven'))
      await waitFor(() => expect(rowIds()).toEqual(['DM-006']))
      expect(screen.getByText('Sprint: Sprint seven')).toBeInTheDocument()

      popTo('/p/DM/DM-004')

      await waitFor(() => expect(selectedId()).toBe('DM-004'))
      expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004'])
      expect(screen.getByText('All tasks · chosen: Sprint seven')).toBeInTheDocument()
    })

    test('a ticket hidden by the / filter clears the filter', async () => {
      setup('/p/DM')
      await screen.findByText('Write the guide')
      fireEvent.change(screen.getByLabelText('Filter tickets'), { target: { value: 'menu' } })
      expect(rowIds()).toEqual(['DM-003', 'DM-004'])

      popTo('/p/DM/DM-006')

      await waitFor(() => expect(selectedId()).toBe('DM-006'))
      expect(screen.getByLabelText('Filter tickets')).toHaveValue('')
    })

    test('typing a filter that hides the selected ticket is not undone', async () => {
      setup('/p/DM/DM-006')
      await waitFor(() => expect(selectedId()).toBe('DM-006'))
      fireEvent.change(screen.getByLabelText('Filter tickets'), { target: { value: 'menu' } })
      expect(rowIds()).toEqual(['DM-003', 'DM-004'])
      expect(screen.getByLabelText('Filter tickets')).toHaveValue('menu')
    })

    test('a blocker click into collapsed Done expands Done and selects it', async () => {
      setup('/p/DM/DM-002')
      const detail = await screen.findByTestId('detail-panel')
      await waitFor(() => expect(within(detail).getByText('Write the guide')).toBeInTheDocument())
      const before = window.history.length
      fireEvent.click(within(detail).getByText('DM-008'))
      await waitFor(() => expect(selectedId()).toBe('DM-008'))
      expect(window.location.pathname).toBe('/p/DM/DM-008')
      expect(window.history.length).toBe(before + 1)
      expect(within(detail).getByText('Draw the logo')).toBeInTheDocument()
    })
  })

  test('a failed poll keeps the rows and shows the error with Retry above them', async () => {
    const { qc } = setup('/p/DM')
    await screen.findByText('Write the guide')
    mocked.listTasks.mockRejectedValueOnce(new Error('poll failed'))
    await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
    expect(await screen.findByText('poll failed')).toBeInTheDocument()
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004'])
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  test('a ticket that fails to render blanks only the detail panel', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    bad.id = 'DM-006'
    setup('/p/DM/DM-006')
    const detail = await screen.findByTestId('detail-panel')
    expect(await within(detail).findByText('cannot show this ticket')).toBeInTheDocument()
    expect(screen.getByTestId('header-title')).toHaveTextContent('Demo')
    expect(screen.getByTestId('project-sidebar')).toBeInTheDocument()
    expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004'])

    fireEvent.click(screen.getByText('Wire the menu'))
    await waitFor(() => expect(within(detail).getByText('Wire the menu')).toBeInTheDocument())
    expect(within(detail).queryByText('cannot show this ticket')).not.toBeInTheDocument()
    quiet.mockRestore()
  })
})

describe('BoardPage keys', () => {
  const board = () => screen.getByTestId('board-list')
  const press = (key: string, target: Element = board(), init: object = {}) =>
    fireEvent.keyDown(target, { key, shiftKey: key.length === 1 && key !== key.toLowerCase(), ...init })
  const status = () => screen.getByTestId('status-bar')
  const noteBox = async () => {
    await waitFor(() => expect(document.getElementById('note-box')).not.toBeNull())
    return document.getElementById('note-box')!
  }

  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    mocked.moveTask.mockImplementation(async (id, s) => ({ ...tasks.find(x => x.id === id)!, status: s as Status }))
    mocked.updateTask.mockImplementation(async (id, input) => ({ ...tasks.find(x => x.id === id)!, ...(input as Partial<Task>) }))
    mocked.deleteTask.mockResolvedValue(undefined)
  })

  afterEach(() => {
    document.getElementById('ka-copy-field')?.remove()
  })

  test('j and k (and the arrows) walk the rows, stopping at the ends, replacing the URL', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    expect(selectedId()).toBe('DM-003')
    press('k')
    expect(selectedId()).toBe('DM-003')
    press('j')
    expect(selectedId()).toBe('DM-002')
    press('ArrowDown')
    press('j')
    press('j')
    expect(selectedId()).toBe('DM-004')
    press('ArrowUp')
    expect(selectedId()).toBe('DM-006')
    expect(window.location.pathname).toBe('/p/DM/DM-006')
  })

  test('m on a ticket in review moves it to done', async () => {
    mocked.listTasks.mockResolvedValue([...tasks, t('DM-009', 'review', 'Check the copy')])
    setup('/p/DM/DM-009')
    await waitFor(() => expect(selectedId()).toBe('DM-009'))
    press('m')
    await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-009', 'done'))
  })

  test('m on a done ticket sends nothing; M moves it back to review', async () => {
    setup('/p/DM/DM-005')
    await waitFor(() => expect(selectedId()).toBe('DM-005'))
    press('m')
    expect(mocked.moveTask).not.toHaveBeenCalled()
    press('M')
    await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-005', 'review'))
  })

  test('typing in the note box triggers no board keys', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    const box = await noteBox()
    for (const key of ['d', 'm', 'n', 'j', 's', 'z']) press(key, box)
    expect(within(status()).queryByText(/Delete DM-002/)).not.toBeInTheDocument()
    expect(screen.queryByText('New Task')).not.toBeInTheDocument()
    expect(mocked.moveTask).not.toHaveBeenCalled()
    expect(mocked.updateTask).not.toHaveBeenCalled()
    expect(selectedId()).toBe('DM-002')
    expect(screen.getByText(collapsed)).toBeInTheDocument()
  })

  test('Escape in the note box leaves it', async () => {
    setup('/p/DM/DM-002')
    const box = await noteBox()
    box.focus()
    press('Escape', box)
    expect(document.activeElement).not.toBe(box)
  })

  test('d asks in the status bar, naming the ticket; y deletes it and selects its neighbour', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('d')
    expect(within(status()).getByText("Delete DM-002 'Write the guide'? y/n")).toBeInTheDocument()
    expect(mocked.deleteTask).not.toHaveBeenCalled()
    mocked.listTasks.mockResolvedValue(tasks.filter(x => x.id !== 'DM-002'))
    press('y')
    await waitFor(() => expect(mocked.deleteTask).toHaveBeenCalledWith('DM-002'))
    await waitFor(() => expect(selectedId()).toBe('DM-006'))
    expect(window.location.pathname).toBe('/p/DM/DM-006')
    expect(within(status()).queryByText(/\? y\/n/)).not.toBeInTheDocument()
  })

  test('any other key cancels the delete and does nothing else', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('d')
    press('j')
    expect(selectedId()).toBe('DM-002')
    expect(within(status()).queryByText(/Delete DM-002/)).not.toBeInTheDocument()
    expect(within(status()).getByText('delete cancelled')).toBeInTheDocument()
    press('y')
    expect(mocked.deleteTask).not.toHaveBeenCalled()
  })

  test('the delete question belongs to its ticket: choosing another drops it', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('d')
    fireEvent.click(screen.getByText('Add the footer'))
    expect(within(status()).queryByText(/Delete DM-002/)).not.toBeInTheDocument()
    press('y')
    expect(mocked.deleteTask).not.toHaveBeenCalled()
  })

  test('/ puts the cursor in the filter box; Escape leaves it, keeping the text; Escape again clears it', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const box = screen.getByLabelText('Filter tickets')
    const ev = press('/')
    expect(ev).toBe(false) // handled: the "/" is not typed into the box
    expect(document.activeElement).toBe(box)
    fireEvent.change(box, { target: { value: 'menu' } })
    press('Escape', box)
    expect(document.activeElement).not.toBe(box)
    expect(box).toHaveValue('menu')
    expect(rowIds()).toEqual(['DM-003', 'DM-004'])
    press('Escape')
    expect(box).toHaveValue('')
  })

  test('Enter in the filter box keeps the filter and goes back to the board, where j walks the filtered rows', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const box = screen.getByLabelText('Filter tickets')
    press('/')
    fireEvent.change(box, { target: { value: 'menu' } })
    const ev = press('Enter', box)
    expect(ev).toBe(false)
    expect(document.activeElement).toBe(board())
    expect(box).toHaveValue('menu')
    expect(selectedId()).toBe('DM-003')
    press('j')
    expect(selectedId()).toBe('DM-004')
    press('j')
    expect(selectedId()).toBe('DM-004')
  })

  test('c without a clipboard (plain http) selects the ID and says how to copy it', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('c')
    expect(await within(status()).findByText('Selected DM-002 — press Ctrl+C')).toBeInTheDocument()
    expect((document.getElementById('ka-copy-field') as HTMLInputElement).value).toBe('DM-002')
  })

  test('c with a clipboard copies the ID', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('c')
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('DM-002'))
    expect(await within(status()).findByText('Copied DM-002')).toBeInTheDocument()
  })

  test('the selected ticket vanishing from a refetch selects its neighbour', async () => {
    const { qc } = setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    mocked.listTasks.mockResolvedValue(tasks.filter(x => x.id !== 'DM-002'))
    await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
    await waitFor(() => expect(selectedId()).toBe('DM-006'))
    expect(window.location.pathname).toBe('/p/DM/DM-006')
    expect(within(screen.getByTestId('detail-panel')).getByText('Add the footer')).toBeInTheDocument()
  })

  test('the last row vanishing selects the row before it', async () => {
    const { qc } = setup('/p/DM/DM-004')
    await waitFor(() => expect(selectedId()).toBe('DM-004'))
    mocked.listTasks.mockResolvedValue(tasks.filter(x => x.id !== 'DM-004'))
    await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
    await waitFor(() => expect(selectedId()).toBe('DM-006'))
  })

  test('after choosing sprint 7, r shows the tickets outside it and s adds the selected one to sprint 7', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    fireEvent.keyDown(screen.getByTestId('project-sidebar'), { key: 'Enter' })
    fireEvent.click(await screen.findByText('Sprint seven'))
    await waitFor(() => expect(rowIds()).toEqual(['DM-006']))
    const loads = mocked.listTasks.mock.calls.length

    press('r')
    await waitFor(() => expect(rowIds()).toEqual(['DM-003', 'DM-002', 'DM-006', 'DM-004']))
    expect(screen.getByText('All tasks · chosen: Sprint seven')).toBeInTheDocument()
    await waitFor(() => expect(mocked.listTasks.mock.calls.length).toBeGreaterThan(loads))

    press('j')
    expect(selectedId()).toBe('DM-002')
    press('s')
    await waitFor(() => expect(mocked.updateTask).toHaveBeenCalledWith('DM-002', { sprint_id: 7 }))
    expect(await within(status()).findByText('Added DM-002 to Sprint seven')).toBeInTheDocument()
  })

  test('s without a chosen sprint says how to choose one', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('s')
    expect(within(status()).getByText('choose a sprint first (enter on a project)')).toBeInTheDocument()
    expect(mocked.updateTask).not.toHaveBeenCalled()
  })

  test('S takes the selected ticket out of its sprint', async () => {
    setup('/p/DM/DM-006')
    await waitFor(() => expect(selectedId()).toBe('DM-006'))
    press('S')
    await waitFor(() => expect(mocked.updateTask).toHaveBeenCalledWith('DM-006', { sprint_id: null }))
  })

  test('Tab and Shift+Tab move focus round the three panels', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const sidebar = screen.getByTestId('project-sidebar')
    const detail = screen.getByTestId('detail-panel')
    press('Tab')
    expect(document.activeElement).toBe(detail)
    press('Tab', detail)
    expect(document.activeElement).toBe(sidebar)
    press('Tab', sidebar)
    expect(document.activeElement).toBe(board())
    press('Tab', board(), { shiftKey: true })
    expect(document.activeElement).toBe(sidebar)
    press('Tab', sidebar, { shiftKey: true })
    expect(document.activeElement).toBe(detail)
    expect(detail.style.borderColor).toBe('var(--ka-accent)')
  })

  test("Tab from the page itself is the browser's: panels are not cycled", async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    document.body.focus()
    for (const shiftKey of [false, true]) {
      const ev = createEvent.keyDown(document.body, { key: 'Tab', shiftKey })
      fireEvent(document.body, ev)
      expect(ev.defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(document.body)
    }
  })

  test('Tab from a control inside a panel is the browser\'s', async () => {
    setup('/p/DM/DM-002')
    const detail = await screen.findByTestId('detail-panel')
    const copy = await within(detail).findByRole('button', { name: 'Copy DM-002' })
    copy.focus()
    const ev = createEvent.keyDown(copy, { key: 'Tab' })
    fireEvent(copy, ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(copy)
  })

  test('Enter on the detail container goes to its first control; Escape comes back out', async () => {
    setup('/p/DM/DM-002')
    const detail = await screen.findByTestId('detail-panel')
    const copy = await within(detail).findByRole('button', { name: 'Copy DM-002' })
    detail.focus()
    press('Enter', detail)
    expect(document.activeElement).toBe(copy)
    press('Escape', copy)
    expect(document.activeElement).toBe(detail)
  })

  test('Enter on the board container goes to its first control; Escape from the New button comes back out', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    board().focus()
    press('Enter')
    expect(document.activeElement).toBe(screen.getByLabelText('Filter tickets'))
    const newButton = within(board()).getByRole('button', { name: '+ New' })
    newButton.focus()
    press('Escape', newButton)
    expect(document.activeElement).toBe(board())
  })

  test('Enter on a button inside a panel presses it, as the browser does', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const newButton = within(board()).getByRole('button', { name: '+ New' })
    newButton.focus()
    const ev = createEvent.keyDown(newButton, { key: 'Enter' })
    fireEvent(newButton, ev)
    expect(ev.defaultPrevented).toBe(false)
  })

  test('n opens the new-ticket form, and keys typed there stay in the form', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    const ev = press('n')
    expect(ev).toBe(false)
    expect(screen.getByText('New Task')).toBeInTheDocument()
    const title = screen.getByPlaceholderText('Title *')
    press('d', title)
    press('j', title)
    expect(within(status()).queryByText(/Delete DM-002/)).not.toBeInTheDocument()
    expect(selectedId()).toBe('DM-002')
    press('Escape', title)
    expect(screen.queryByText('New Task')).not.toBeInTheDocument()
  })

  test('a new ticket is named, selected and revealed even when the sprint filter would hide it', async () => {
    const made = t('DM-009', 'backlog', 'Plan the launch')
    mocked.createTask.mockResolvedValue(made)
    setup('/p/DM')
    await screen.findByText('Write the guide')
    fireEvent.keyDown(screen.getByTestId('project-sidebar'), { key: 'Enter' })
    fireEvent.click(await screen.findByText('Sprint seven'))
    await waitFor(() => expect(rowIds()).toEqual(['DM-006']))
    mocked.listTasks.mockResolvedValue([...tasks, made])
    press('n')
    fireEvent.change(screen.getByPlaceholderText('Title *'), { target: { value: 'Plan the launch' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(await within(status()).findByText('Created DM-009')).toBeInTheDocument()
    await waitFor(() => expect(selectedId()).toBe('DM-009'))
    expect(window.location.pathname).toBe('/p/DM/DM-009')
    expect(screen.getByText('All tasks · chosen: Sprint seven')).toBeInTheDocument()
  })

  test('e opens the edit form on the selected ticket', async () => {
    setup('/p/DM/DM-002')
    await waitFor(() => expect(selectedId()).toBe('DM-002'))
    press('e')
    expect(screen.getByText('Edit DM-002')).toBeInTheDocument()
  })

  test('a puts the cursor in the note box', async () => {
    setup('/p/DM/DM-002')
    const box = await noteBox()
    const ev = press('a')
    expect(ev).toBe(false) // the "a" is not typed into the box
    expect(document.activeElement).toBe(box)
  })

  test('z shows and hides Done', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    press('z')
    expect(screen.queryByText(collapsed)).not.toBeInTheDocument()
    expect(rowIds()).toContain('DM-001')
    press('z')
    expect(screen.getByText(collapsed)).toBeInTheDocument()
  })

  test('? lists the keys; Escape closes the list', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    press('?')
    const help = screen.getByRole('dialog', { name: 'Keys' })
    expect(within(help).getByText('copy the ticket ID')).toBeInTheDocument()
    press('d', help)
    expect(within(status()).queryByText(/Delete/)).not.toBeInTheDocument()
    press('Escape', help)
    expect(screen.queryByRole('dialog', { name: 'Keys' })).not.toBeInTheDocument()
  })

  describe('a ticket that leaves the board on its own', () => {
    const movedToDone = () => tasks.map(x => (x.id === 'DM-002' ? { ...x, status: 'done' as Status } : x))

    test('while its note box holds a draft, it stays on show with the draft and the cursor', async () => {
      const { qc } = setup('/p/DM/DM-002')
      await waitFor(() => expect(selectedId()).toBe('DM-002'))
      const box = await noteBox()
      act(() => box.focus())
      fireEvent.change(box, { target: { value: 'half a thought' } })
      mocked.listTasks.mockResolvedValue(movedToDone())
      mocked.getTask.mockImplementation(async id => movedToDone().find(x => x.id === id)!)
      await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
      await waitFor(() => expect(headings()).toContain('◆ Done (5)'))
      const detail = screen.getByTestId('detail-panel')
      expect(within(detail).getByText('Write the guide')).toBeInTheDocument()
      expect(document.getElementById('note-box')).toBe(box)
      expect(box).toHaveValue('half a thought')
      expect(document.activeElement).toBe(box)
      expect(window.location.pathname).toBe('/p/DM/DM-002')

      // Emptied and left: now the neighbour is shown, and the status bar says why.
      fireEvent.change(box, { target: { value: '' } })
      press('Escape', box)
      await waitFor(() => expect(selectedId()).toBe('DM-006'))
      expect(within(status()).getByText(/DM-002 moved to Done; now showing DM-006/)).toBeInTheDocument()
    })

    test('deleted elsewhere while a note is being written: the draft stays, with a message', async () => {
      const { qc } = setup('/p/DM/DM-002')
      await waitFor(() => expect(selectedId()).toBe('DM-002'))
      const box = await noteBox()
      act(() => box.focus())
      fireEvent.change(box, { target: { value: 'keep me' } })
      mocked.listTasks.mockResolvedValue(tasks.filter(x => x.id !== 'DM-002'))
      mocked.getTask.mockRejectedValue(new Error('not found'))
      await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
      await waitFor(() => expect(headings()).toContain('◆ Todo (1)'))
      const detail = screen.getByTestId('detail-panel')
      expect(within(detail).getByText('Write the guide')).toBeInTheDocument()
      expect(within(detail).getByText(/DM-002 is no longer on the board/)).toBeInTheDocument()
      expect(document.getElementById('note-box')).toHaveValue('keep me')
    })

    test('after the board moved the selection, ticket keys wait until the user moves', async () => {
      const { qc } = setup('/p/DM/DM-002')
      await waitFor(() => expect(selectedId()).toBe('DM-002'))
      board().focus()
      mocked.listTasks.mockResolvedValue(movedToDone())
      await act(() => qc.refetchQueries({ queryKey: ['tasks'] }))
      await waitFor(() => expect(selectedId()).toBe('DM-006'))
      expect(within(status()).getByText(/DM-002 moved to Done; now showing DM-006/)).toBeInTheDocument()

      press('d')
      press('y')
      press('m')
      press('a')
      expect(mocked.deleteTask).not.toHaveBeenCalled()
      expect(mocked.moveTask).not.toHaveBeenCalled()
      expect(document.activeElement).not.toBe(document.getElementById('note-box'))
      expect(screen.queryByText(/Delete DM-006/)).not.toBeInTheDocument()

      press('j')
      expect(selectedId()).toBe('DM-004')
      expect(within(status()).queryByText(/now showing/)).not.toBeInTheDocument()
      press('m')
      await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-004', 'review'))
    })

    test('the user\'s own delete moves on without a notice', async () => {
      setup('/p/DM/DM-002')
      await waitFor(() => expect(selectedId()).toBe('DM-002'))
      press('d')
      mocked.listTasks.mockResolvedValue(tasks.filter(x => x.id !== 'DM-002'))
      press('y')
      await waitFor(() => expect(selectedId()).toBe('DM-006'))
      expect(within(status()).queryByText(/now showing/)).not.toBeInTheDocument()
      press('m')
      await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-006', 'in_progress'))
    })
  })

  test('after a status pick in the detail, focus is on the detail panel, so the next key is a board key', async () => {
    setup('/p/DM/DM-002')
    const detail = await screen.findByTestId('detail-panel')
    const select = await within(detail).findByLabelText('Status')
    act(() => select.focus())
    fireEvent.change(select, { target: { value: 'review' } })
    await waitFor(() => expect(mocked.moveTask).toHaveBeenCalledWith('DM-002', 'review'))
    expect(document.activeElement).toBe(detail)
  })

  test('the delete question does not come back when its ticket is chosen again', async () => {
    setup('/p/DM/DM-004')
    await waitFor(() => expect(selectedId()).toBe('DM-004'))
    press('d')
    fireEvent.click(screen.getByText('Add the footer'))
    fireEvent.click(screen.getByText('Wire the menu'))
    expect(selectedId()).toBe('DM-004')
    expect(within(status()).queryByText(/Delete DM-004/)).not.toBeInTheDocument()
    press('y')
    expect(mocked.deleteTask).not.toHaveBeenCalled()
  })

  test('a key the sidebar handles also cancels the delete question, and is used up', async () => {
    setup('/p/DM/DM-004')
    await waitFor(() => expect(selectedId()).toBe('DM-004'))
    press('d')
    press('j', screen.getByTestId('project-sidebar'))
    expect(within(status()).queryByText(/Delete DM-004/)).not.toBeInTheDocument()
    expect(within(status()).getByText('delete cancelled')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/p/DM/DM-004')
    press('y')
    expect(mocked.deleteTask).not.toHaveBeenCalled()
  })

  test('closing the new-ticket form opened from the sidebar gives focus back to the sidebar', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const sidebar = screen.getByTestId('project-sidebar')
    act(() => sidebar.focus())
    press('n', sidebar)
    const title = screen.getByPlaceholderText('Title *')
    press('Escape', title)
    expect(screen.queryByText('New Task')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(sidebar)
    press('j', sidebar)
    await waitFor(() => expect(window.location.pathname).toBe('/p/ZZ'))
  })

  test('closing Add synced project gives focus back to the sidebar', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const sidebar = screen.getByTestId('project-sidebar')
    act(() => sidebar.focus())
    fireEvent.click(screen.getByText('+ Add synced project'))
    const dialog = screen.getByRole('dialog', { name: 'Add synced project' })
    expect(document.activeElement).toBe(within(dialog).getByPlaceholderText('Primary URL (https://...)'))
    press('Escape', document.activeElement!)
    expect(screen.queryByRole('dialog', { name: 'Add synced project' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(sidebar)
  })

  test('the key list keeps focus on Tab and still closes on Escape and ?', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    act(() => board().focus())
    press('?')
    const help = screen.getByRole('dialog', { name: 'Keys' })
    const tab = createEvent.keyDown(help, { key: 'Tab' })
    fireEvent(help, tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(help.contains(document.activeElement)).toBe(true)
    // Even with focus lost to the page, Escape closes it.
    act(() => (document.activeElement as HTMLElement).blur())
    press('Escape', document.body)
    expect(screen.queryByRole('dialog', { name: 'Keys' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(board())
    press('?')
    expect(screen.getByRole('dialog', { name: 'Keys' })).toBeInTheDocument()
    act(() => (document.activeElement as HTMLElement).blur())
    press('?', document.body)
    expect(screen.queryByRole('dialog', { name: 'Keys' })).not.toBeInTheDocument()
  })

  test('Ctrl+R and other browser shortcuts are left alone', async () => {
    setup('/p/DM')
    await screen.findByText('Write the guide')
    const loads = mocked.listTasks.mock.calls.length
    const ev = createEvent.keyDown(board(), { key: 'r', ctrlKey: true })
    fireEvent(board(), ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(mocked.listTasks.mock.calls.length).toBe(loads)
  })
})
