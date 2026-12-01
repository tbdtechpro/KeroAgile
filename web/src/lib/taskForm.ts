import type { Priority, Status, Task } from '../api/types'
import { FORM_FIELDS, type TaskFormValues } from '../api/patch'

// What the edit form's boxes hold, as typed: one string per field.
export type FormText = Record<keyof TaskFormValues, string>

// The form's starting point: the values it opened with (or last reloaded),
// their text, and the ticket's updated_at at that moment.
export type FormBase = { values: TaskFormValues; text: FormText; updatedAt: string }

export function toFormValues(task: Task): TaskFormValues {
  return {
    title: task.title,
    description: task.description ?? '',
    status: task.status,
    priority: task.priority,
    assignee_id: task.assignee_id ?? null,
    points: task.points ?? null,
    labels: task.labels ?? [],
    sprint_id: task.sprint_id ?? null,
  }
}

export function toFormText(v: TaskFormValues): FormText {
  return {
    title: v.title,
    description: v.description,
    status: v.status,
    priority: v.priority,
    assignee_id: v.assignee_id ?? '',
    points: v.points != null ? String(v.points) : '',
    labels: v.labels.join(', '),
    sprint_id: v.sprint_id != null ? String(v.sprint_id) : '',
  }
}

export function formBase(values: TaskFormValues, updatedAt: string): FormBase {
  return { values, text: toFormText(values), updatedAt }
}

function parse(text: FormText): TaskFormValues {
  const points = text.points.trim() === '' ? null : parseInt(text.points, 10)
  return {
    title: text.title.trim(),
    description: text.description,
    status: text.status as Status,
    priority: text.priority as Priority,
    assignee_id: text.assignee_id || null,
    points: points === null || Number.isNaN(points) ? null : points,
    labels: text.labels.split(',').map(s => s.trim()).filter(Boolean),
    sprint_id: text.sprint_id ? Number(text.sprint_id) : null,
  }
}

// The values the form holds now. A box whose text is as it opened gives the
// value it opened with exactly, so an untouched field never reads as changed
// (a title with a trailing space, labels written differently).
export function readForm(text: FormText, base: FormBase): TaskFormValues {
  const parsed = parse(text)
  const out = { ...parsed }
  for (const k of FORM_FIELDS) {
    if (text[k] === base.text[k]) (out as Record<keyof TaskFormValues, unknown>)[k] = base.values[k]
  }
  return out
}

// How a clash is named to the user.
export const FIELD_NAME: Record<keyof TaskFormValues, string> = {
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  assignee_id: 'assignee',
  points: 'points',
  labels: 'labels',
  sprint_id: 'sprint',
}
