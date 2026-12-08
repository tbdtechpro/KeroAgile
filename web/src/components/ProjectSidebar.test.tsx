import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import type { Project, SprintSummary } from '../api/types'
import type { SprintFilter } from '../lib/projects'

vi.mock('../api/client', () => ({
  api: {
    listProjects: vi.fn(),
    listSprints: vi.fn(),
    listArtifacts: vi.fn(),
    createSprint: vi.fn(),
  },
}))

import { api } from '../api/client'
import ProjectSidebar from './ProjectSidebar'

const mocked = vi.mocked(api)
const counts = { backlog: 3, todo: 2, in_progress: 1, review: 0, done: 4 }
const proj = (id: string, name: string) => ({ id, name, counts, open: 6 }) as unknown as Project
const sprint = (id: number, name: string): SprintSummary => ({
  sprint: { id, project_id: 'AA', name, start_date: null, end_date: null, status: 'active' },
  task_count: 2,
})

type Props = React.ComponentProps<typeof ProjectSidebar>

// Holds the sprint filter as the board page does: choosing a sprint row sets it.
function Stateful(props: Props) {
  const [filter, setFilter] = useState<SprintFilter>(props.sprintFilter)
  return <ProjectSidebar {...props} sprintFilter={filter} onSelectSprint={f => { props.onSelectSprint(f); setFilter(f) }} />
}

function setup(props: Partial<Props> = {}, { stateful = false } = {}) {
  const onSelectProject = vi.fn()
  const onSelectSprint = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const all: Props = {
    projectId: 'AA',
    sprintFilter: { kind: 'all' },
    onSelectProject,
    onSelectSprint,
    focused: true,
    onToast: () => {},
    ...props,
  }
  const Sidebar = stateful ? Stateful : ProjectSidebar
  const utils = render(
    <QueryClientProvider client={qc}>
      <Sidebar {...all} />
    </QueryClientProvider>,
  )
  const rerender = (more: Partial<Props>) =>
    utils.rerender(
      <QueryClientProvider client={qc}>
        <Sidebar {...all} {...more} />
      </QueryClientProvider>,
    )
  return { ...utils, rerender, onSelectProject, onSelectSprint, box: () => screen.getByTestId('project-sidebar') }
}

const boardCount = (label: string) => screen.getByText(label, { selector: 'span' }).nextElementSibling?.textContent
const highlighted = () => screen.getAllByRole('button').find(b => b.textContent?.startsWith('▶ '))?.textContent

beforeEach(() => {
  vi.resetAllMocks()
  mocked.listProjects.mockResolvedValue([proj('ZZ', 'Gamma'), proj('AA', 'Alpha'), proj('BB', 'Beta')])
  mocked.listSprints.mockResolvedValue([sprint(7, 'Sprint seven')])
  mocked.listArtifacts.mockResolvedValue([])
})

describe('ProjectSidebar', () => {
  test('lists projects by name and shows the selected project board counts', async () => {
    setup()
    await screen.findByText('Alpha')
    const names = screen.getAllByTestId('project-row').map(r => r.firstElementChild?.textContent)
    expect(names.map(n => n?.replace(/^[▶\s]+/, ''))).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(screen.getByText('BOARD')).toBeTruthy()
    expect(screen.getByText('In Progress')).toBeTruthy()
    expect(screen.getByText('↵ sprints')).toBeTruthy()
  })

  test('arrow down selects the next project', async () => {
    const { box, onSelectProject } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    // A cursor move: the page replaces the URL rather than adding to history.
    expect(onSelectProject).toHaveBeenCalledWith('BB', { replace: true })
  })

  test('a handled key is default-prevented', async () => {
    const { box } = setup()
    await screen.findByText('Alpha')
    const ev = new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true })
    box().dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  })

  test('clicking a project selects it', async () => {
    const { onSelectProject } = setup()
    fireEvent.click(await screen.findByText('Gamma'))
    expect(onSelectProject).toHaveBeenCalledWith('ZZ')
  })

  test('enter shows the sprint rows and esc returns', async () => {
    const { box } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(screen.getByText('All tasks')).toBeTruthy()
    expect(screen.getByText('No sprint')).toBeTruthy()
    expect(screen.getByText('My tasks only')).toBeTruthy()
    await screen.findByText(/Sprint seven/)
    expect(screen.getByText('n new · esc back')).toBeTruthy()
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.getByText('↵ sprints')).toBeTruthy()
  })

  test('choosing No sprint reports it', async () => {
    const { box, onSelectSprint } = setup({}, { stateful: true })
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'j' })
    expect(onSelectSprint).toHaveBeenLastCalledWith({ kind: 'none' })
    fireEvent.keyDown(box(), { key: 'j' })
    expect(onSelectSprint).toHaveBeenLastCalledWith({ kind: 'mine' })
    await screen.findByText(/Sprint seven/)
    fireEvent.keyDown(box(), { key: 'j' })
    expect(onSelectSprint).toHaveBeenLastCalledWith({ kind: 'sprint', id: 7 })
  })

  test('clicking a sprint row reports it', async () => {
    const { box, onSelectSprint } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.click(screen.getByText('No sprint'))
    expect(onSelectSprint).toHaveBeenCalledWith({ kind: 'none' })
  })

  test('slash focuses the filter, which narrows the list; typing keys are not list keys', async () => {
    const { box, onSelectProject } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: '/' })
    const input = screen.getByPlaceholderText('filter') as HTMLInputElement
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'bet' } })
    fireEvent.keyDown(input, { key: 'j' })
    expect(onSelectProject).not.toHaveBeenCalled()
    expect(screen.getAllByTestId('project-row')).toHaveLength(1)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(document.activeElement).toBe(box())
  })

  test('n opens the new sprint form and creates a sprint', async () => {
    mocked.createSprint.mockResolvedValue(sprint(8, 'Next').sprint)
    const { box } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'n' })
    const name = screen.getByLabelText('New sprint')
    fireEvent.keyDown(name, { key: 'j' })
    fireEvent.change(name, { target: { value: 'Next' } })
    fireEvent.submit(name.closest('form')!)
    await waitFor(() => expect(mocked.createSprint).toHaveBeenCalledWith('Next', 'AA'))
  })

  test('each project row shows its open-ticket count', async () => {
    setup()
    await screen.findByText('Alpha')
    const row = screen.getAllByTestId('project-row')[0]
    expect(within(row).getByTitle('6 open tickets')).toHaveTextContent('6')
  })

  test('BOARD counts come from the board when given, else from the project', async () => {
    const { rerender } = setup()
    await screen.findByText('Alpha')
    expect(boardCount('Done')).toBe('4')
    rerender({ boardCounts: { backlog: 9, todo: 0, in_progress: 0, review: 1, done: 0 } })
    expect(boardCount('Backlog')).toBe('9')
    expect(boardCount('Done')).toBe('0')
  })

  test('only the rows scroll: heading, filter, BOARD and the buttons stay put', async () => {
    setup()
    await screen.findByText('Alpha')
    const list = screen.getByTestId('sidebar-rows')
    expect(list.className).toMatch(/overflow-y-auto/)
    expect(screen.getByTestId('project-sidebar').className).not.toMatch(/overflow-y-auto/)
    expect(list.contains(screen.getByText('BOARD'))).toBe(false)
    expect(list.contains(screen.getByText('+ Add synced project'))).toBe(false)
    expect(list.contains(screen.getByPlaceholderText('filter'))).toBe(false)
  })

  test('the current project row is kept in view', async () => {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    const { rerender } = setup()
    await screen.findByText('Alpha')
    spy.mockClear()
    rerender({ projectId: 'ZZ' })
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' })
    expect(spy.mock.contexts.at(-1)).toBe(screen.getAllByTestId('project-row')[2])
  })

  test('the sprint row highlighted follows the filter, whoever changed it', async () => {
    const { box, rerender } = setup({ sprintFilter: { kind: 'sprint', id: 7 } })
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    await screen.findByText(/Sprint seven/)
    expect(highlighted()).toMatch(/Sprint seven/)
    // The page went back to another project (Back, a blocker link): all tasks.
    rerender({ projectId: 'BB', sprintFilter: { kind: 'all' } })
    expect(highlighted()).toBe('▶ All tasks')
  })

  test('Enter in the sprint list applies the highlighted row and goes back to the projects', async () => {
    const { box, onSelectSprint } = setup({ sprintFilter: { kind: 'none' } })
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onSelectSprint).toHaveBeenLastCalledWith({ kind: 'none' })
    expect(screen.getByText('↵ sprints')).toBeTruthy()
  })

  test('the new-sprint form sends once however often it is submitted, and Escape gives focus back', async () => {
    let finish: (v: unknown) => void = () => {}
    mocked.createSprint.mockReturnValue(new Promise(r => { finish = r }) as never)
    const { box } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'Enter' })
    fireEvent.keyDown(box(), { key: 'n' })
    const name = screen.getByLabelText('New sprint')
    fireEvent.change(name, { target: { value: 'Next' } })
    fireEvent.submit(name.closest('form')!)
    await waitFor(() => expect(mocked.createSprint).toHaveBeenCalledTimes(1))
    fireEvent.submit(name.closest('form')!)
    fireEvent.submit(name.closest('form')!)
    await act(async () => { await new Promise(r => setTimeout(r, 10)) })
    expect(mocked.createSprint).toHaveBeenCalledTimes(1)
    await act(async () => finish(sprint(8, 'Next').sprint))
    fireEvent.keyDown(box(), { key: 'n' })
    fireEvent.keyDown(screen.getByLabelText('New sprint'), { key: 'Escape' })
    expect(document.activeElement).toBe(box())
  })

  test('the unfiled-files list opens over the page, outside the sidebar, within the window', async () => {
    mocked.listArtifacts.mockResolvedValue([
      { id: 1, name: 'out.log', kind: 'log', size: 10, sha256: 'ab', where: 'here', created_at: '2026-01-01T00:00:00Z' },
    ] as never)
    setup()
    fireEvent.click(await screen.findByRole('button', { name: /Unfiled files \(1\)/ }))
    const pop = screen.getByTestId('unfiled-popover')
    expect(screen.getByTestId('project-sidebar').contains(pop)).toBe(false)
    expect(pop.style.position).toBe('fixed')
  })

  function press(target: Element, init: KeyboardEventInit) {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(ev)
    return ev
  }

  test('keys from a modal opened by the sidebar are neither handled nor prevented', async () => {
    const { onSelectProject } = setup()
    await screen.findByText('Alpha')
    fireEvent.click(screen.getByText('+ Add synced project'))
    const field = [...document.querySelectorAll('input')].pop()
    const ev = press(field!, { key: 'k' })
    const ev2 = press([...document.querySelectorAll('button')].pop()!, { key: 'j' })
    expect(ev.defaultPrevented).toBe(false)
    expect(ev2.defaultPrevented).toBe(false)
    expect(onSelectProject).not.toHaveBeenCalled()
    // Escape is the dialog's own: it closes it, and focus goes back to the sidebar.
    fireEvent.keyDown(field!, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Add synced project' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(screen.getByTestId('project-sidebar'))
  })

  test.each(['textarea', 'select', 'button'])('keys from a %s inside the sidebar are ignored', async tag => {
    const { box, onSelectProject } = setup()
    await screen.findByText('Alpha')
    const el = document.createElement(tag)
    box().appendChild(el)
    const ev = press(el, { key: 'j' })
    expect(ev.defaultPrevented).toBe(false)
    expect(onSelectProject).not.toHaveBeenCalled()
  })

  test('Ctrl, Cmd and Alt combinations are neither handled nor prevented', async () => {
    const { box, onSelectProject } = setup()
    await screen.findByText('Alpha')
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(press(box(), { key: 'j', ...mod }).defaultPrevented).toBe(false)
      expect(press(box(), { key: 'Enter', ...mod }).defaultPrevented).toBe(false)
    }
    expect(onSelectProject).not.toHaveBeenCalled()
  })
})
