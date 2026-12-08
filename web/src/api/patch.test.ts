import { describe, expect, test } from 'vitest'
import { buildTaskPatch, rebaseForm, type TaskFormValues } from './patch'

const opened: TaskFormValues = {
  title: 'A', description: 'd', status: 'todo', priority: 'medium',
  assignee_id: 'demo', points: 3, labels: ['x'], sprint_id: 7,
}

describe('buildTaskPatch', () => {
  test('only changed fields are sent', () => {
    expect(buildTaskPatch(opened, { ...opened, title: 'B' }, 'T0')).toEqual({ title: 'B', expected_updated_at: 'T0' })
  })
  test('emptied optional fields are sent as null', () => {
    expect(buildTaskPatch(opened, { ...opened, assignee_id: null, points: null, sprint_id: null, labels: [] }, 'T0'))
      .toEqual({ assignee_id: null, points: null, sprint_id: null, labels: null, expected_updated_at: 'T0' })
  })
  test('no change, no request', () => {
    expect(buildTaskPatch(opened, { ...opened, labels: ['x'] }, 'T0')).toBeNull()
  })
  test('changed labels are sent as a list', () => {
    expect(buildTaskPatch(opened, { ...opened, labels: ['x', 'y'] }, 'T0')).toEqual({ labels: ['x', 'y'], expected_updated_at: 'T0' })
  })
})

describe('rebaseForm', () => {
  test('takes the server value for every field the user left alone', () => {
    const server = { ...opened, description: 'server', points: 5 }
    expect(rebaseForm(opened, { ...opened, title: 'mine' }, server)).toEqual({
      values: { ...server, title: 'mine' },
      clashes: [],
    })
  })
  test('keeps the user value where the server did not change the field', () => {
    const current = { ...opened, assignee_id: null, labels: ['x', 'y'] }
    expect(rebaseForm(opened, current, { ...opened })).toEqual({ values: current, clashes: [] })
  })
  test('a field both changed keeps the typed value and is named as a clash', () => {
    const current = { ...opened, title: 'mine', labels: ['mine'], priority: 'high' as const }
    const server = { ...opened, title: 'theirs', labels: ['theirs'], status: 'done' as const }
    expect(rebaseForm(opened, current, server)).toEqual({
      values: { ...server, title: 'mine', labels: ['mine'], priority: 'high' },
      clashes: ['title', 'labels'],
    })
  })
  test('both changing a field to the same value is not a clash', () => {
    const current = { ...opened, sprint_id: 9 }
    expect(rebaseForm(opened, current, { ...opened, sprint_id: 9 }).clashes).toEqual([])
  })
})
