import { describe, expect, test } from 'vitest'
import { collapsedLine, groupTasks, neighbourOf, revealOptions, visibleIds, STATUS_LABEL, STATUS_ORDER } from './board'
import type { Status, Task } from '../api/types'

const t = (id: string, status: Status, extra: Partial<Task> = {}): Task =>
  ({
    id,
    project_id: 'DM',
    title: `Ticket ${id}`,
    status,
    priority: 'medium',
    sprint_id: null,
    assignee_id: null,
    labels: null,
    blockers: null,
    blocking: null,
    ...extra,
  }) as Task

const all = { kind: 'all' } as const
const base = { doneExpanded: false, filter: '', sprint: all, me: null }

const tasks = [
  t('DM-001', 'done'),
  t('DM-002', 'todo', { title: 'Write the guide', labels: ['Docs'] }),
  t('DM-003', 'backlog', { sprint_id: 7, assignee_id: 'demo' }),
  t('DM-004', 'review', { assignee_id: 'claude' }),
  t('DM-005', 'in_progress', { labels: null }),
  t('DM-006', 'done'),
  t('DM-007', 'todo', { sprint_id: 7 }),
  t('DM-008', 'done'),
  t('DM-009', 'done', { sprint_id: 7 }),
]

describe('STATUS_ORDER and STATUS_LABEL', () => {
  test('follow the TUI', () => {
    expect(STATUS_ORDER).toEqual(['backlog', 'todo', 'in_progress', 'review', 'done'])
    expect(STATUS_ORDER.map(s => STATUS_LABEL[s])).toEqual(['Backlog', 'Todo', 'In Progress', 'Review', 'Done'])
  })
})

describe('groupTasks', () => {
  test('gives one section per status in TUI order, rows in list order', () => {
    const s = groupTasks(tasks, { ...base, doneExpanded: true })
    expect(s.map(x => x.status)).toEqual(STATUS_ORDER)
    expect(s.map(x => x.label)).toEqual(['Backlog', 'Todo', 'In Progress', 'Review', 'Done'])
    expect(s[1].rows.map(r => r.id)).toEqual(['DM-002', 'DM-007'])
    expect(s.map(x => x.total)).toEqual([1, 2, 1, 1, 4])
    expect(s.every(x => !x.collapsed)).toBe(true)
  })

  test('collapsed Done keeps its total and has no rows', () => {
    const done = groupTasks(tasks, base)[4]
    expect(done).toEqual({ status: 'done', label: 'Done', total: 4, rows: [], collapsed: true })
  })

  test('Done collapses only with more than 3 tickets, as in the TUI', () => {
    const three = tasks.filter(x => x.id !== 'DM-009')
    const done = groupTasks(three, base)[4]
    expect(done.collapsed).toBe(false)
    expect(done.rows.map(r => r.id)).toEqual(['DM-001', 'DM-006', 'DM-008'])
  })

  test('Done counts its tickets after the filters when deciding to collapse', () => {
    const done = groupTasks(tasks, { ...base, sprint: { kind: 'none' } })[4]
    expect(done.total).toBe(3)
    expect(done.collapsed).toBe(false)
  })

  test('only Done collapses', () => {
    const s = groupTasks(tasks, base)
    expect(s.slice(0, 4).every(x => !x.collapsed && x.rows.length === x.total)).toBe(true)
  })

  test('empty statuses still have a section', () => {
    const s = groupTasks([t('DM-001', 'review')], base)
    expect(s.map(x => x.total)).toEqual([0, 0, 0, 1, 0])
  })

  test('the filter matches the ID, ignoring case', () => {
    const s = groupTasks(tasks, { ...base, filter: 'dm-002' })
    expect(visibleIds(s)).toEqual(['DM-002'])
    expect(s.map(x => x.total)).toEqual([0, 1, 0, 0, 0])
  })

  test('the filter matches the title, ignoring case', () => {
    expect(visibleIds(groupTasks(tasks, { ...base, filter: 'GUIDE' }))).toEqual(['DM-002'])
  })

  test('the filter matches a label, ignoring case', () => {
    expect(visibleIds(groupTasks(tasks, { ...base, filter: 'docs' }))).toEqual(['DM-002'])
  })

  test('the filter ignores surrounding spaces', () => {
    expect(visibleIds(groupTasks(tasks, { ...base, filter: '  dm-005 ' }))).toEqual(['DM-005'])
  })

  test('the filter counts against Done', () => {
    const done = groupTasks(tasks, { ...base, filter: 'dm-006' })[4]
    expect(done.total).toBe(1)
    expect(done.rows.map(r => r.id)).toEqual(['DM-006'])
  })

  test('sprint "none" keeps only tickets with no sprint', () => {
    const ids = visibleIds(groupTasks(tasks, { ...base, doneExpanded: true, sprint: { kind: 'none' } }))
    expect(ids).toEqual(['DM-002', 'DM-005', 'DM-004', 'DM-001', 'DM-006', 'DM-008'])
  })

  test('a sprint keeps only its tickets', () => {
    const ids = visibleIds(groupTasks(tasks, { ...base, sprint: { kind: 'sprint', id: 7 } }))
    expect(ids).toEqual(['DM-003', 'DM-007', 'DM-009'])
  })

  test('"mine" keeps the tickets assigned to me', () => {
    const ids = visibleIds(groupTasks(tasks, { ...base, sprint: { kind: 'mine' }, me: 'demo' }))
    expect(ids).toEqual(['DM-003'])
  })

  test('"mine" with nobody signed in keeps nothing, not the unassigned', () => {
    const ids = visibleIds(groupTasks(tasks, { ...base, doneExpanded: true, sprint: { kind: 'mine' }, me: null }))
    expect(ids).toEqual([])
  })
})

describe('visibleIds', () => {
  test('lists the rows on screen, top to bottom, skipping collapsed Done', () => {
    expect(visibleIds(groupTasks(tasks, base))).toEqual(['DM-003', 'DM-002', 'DM-007', 'DM-005', 'DM-004'])
  })

  test('includes Done when expanded', () => {
    expect(visibleIds(groupTasks(tasks, { ...base, doneExpanded: true })).slice(-4)).toEqual(['DM-001', 'DM-006', 'DM-008', 'DM-009'])
  })
})

describe('neighbourOf', () => {
  const before = ['A', 'B', 'C', 'D']

  test('picks the ticket now at the gone one\'s position', () => {
    expect(neighbourOf(['A', 'C', 'D'], 'B', before)).toBe('C')
  })

  test('picks the one before when the last row went', () => {
    expect(neighbourOf(['A', 'B', 'C'], 'D', before)).toBe('C')
  })

  test('picks the last row when several at the end went', () => {
    expect(neighbourOf(['A'], 'C', before)).toBe('A')
  })

  test('is null when nothing is left', () => {
    expect(neighbourOf([], 'A', ['A'])).toBeNull()
  })

  test('is null when the ticket was not on the list before', () => {
    expect(neighbourOf(['A', 'B'], 'X', before)).toBeNull()
  })

  test('keeps a ticket that is still there', () => {
    expect(neighbourOf(['B', 'A'], 'A', before)).toBe('A')
  })
})

describe('collapsedLine', () => {
  test('uses the TUI\'s words, pluralised', () => {
    expect(collapsedLine(4)).toBe('4 tasks  ▸ collapsed  [z] expand')
    expect(collapsedLine(1)).toBe('1 task  ▸ collapsed  [z] expand')
  })
})

describe('revealOptions', () => {
  test('leaves the options alone when the ticket is on show', () => {
    expect(revealOptions(tasks, 'DM-002', base)).toBe(base)
  })

  test('expands Done for a ticket in collapsed Done', () => {
    expect(revealOptions(tasks, 'DM-006', base)).toEqual({ ...base, doneExpanded: true })
  })

  test('clears a text filter that hides the ticket', () => {
    const opts = { ...base, filter: 'guide' }
    expect(revealOptions(tasks, 'DM-005', opts)).toEqual(base)
  })

  test('keeps a text filter that matches the ticket', () => {
    const opts = { ...base, filter: 'dm-00', sprint: { kind: 'none' } as const }
    expect(revealOptions(tasks, 'DM-007', opts)).toEqual({ ...opts, sprint: all })
  })

  test('resets a sprint filter that hides the ticket to all', () => {
    const opts = { ...base, sprint: { kind: 'sprint', id: 7 } as const }
    expect(revealOptions(tasks, 'DM-002', opts)).toEqual(base)
  })

  test('undoes every kind of hiding at once', () => {
    const opts = { ...base, filter: 'guide', sprint: { kind: 'mine' } as const, me: 'demo' }
    const next = revealOptions(tasks, 'DM-001', opts)
    expect(next).toEqual({ ...opts, filter: '', sprint: all, doneExpanded: true })
    expect(visibleIds(groupTasks(tasks, next))).toContain('DM-001')
  })

  test('leaves the options alone for a ticket not in the list', () => {
    expect(revealOptions(tasks, 'XX-001', { ...base, filter: 'guide' })).toEqual({ ...base, filter: 'guide' })
  })
})
