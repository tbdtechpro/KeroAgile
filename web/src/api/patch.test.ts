import { describe, expect, test } from 'vitest'
import { buildTaskPatch, type TaskFormValues } from './patch'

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
