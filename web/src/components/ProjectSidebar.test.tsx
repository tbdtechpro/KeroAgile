import { describe, expect, test, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Project, SprintSummary } from '../api/types'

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

function setup(props: Partial<React.ComponentProps<typeof ProjectSidebar>> = {}) {
  const onSelectProject = vi.fn()
  const onSelectSprint = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const utils = render(
    <QueryClientProvider client={qc}>
      <ProjectSidebar
        projectId="AA"
        sprintFilter={{ kind: 'all' }}
        onSelectProject={onSelectProject}
        onSelectSprint={onSelectSprint}
        focused
        onToast={() => {}}
        {...props}
      />
    </QueryClientProvider>,
  )
  return { ...utils, onSelectProject, onSelectSprint, box: () => screen.getByTestId('project-sidebar') }
}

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
    const names = screen.getAllByTestId('project-row').map(r => r.textContent)
    expect(names.map(n => n?.replace(/^[▶\s]+/, ''))).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(screen.getByText('BOARD')).toBeTruthy()
    expect(screen.getByText('In Progress')).toBeTruthy()
    expect(screen.getByText('↵ sprints')).toBeTruthy()
  })

  test('arrow down selects the next project', async () => {
    const { box, onSelectProject } = setup()
    await screen.findByText('Alpha')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(onSelectProject).toHaveBeenCalledWith('BB')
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
    const { box, onSelectSprint } = setup()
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
