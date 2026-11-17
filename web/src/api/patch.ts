import type { Priority, Status, TaskPatchBody } from './types'

export type TaskFormValues = {
  title: string
  description: string
  status: Status
  priority: Priority
  assignee_id: string | null
  points: number | null
  labels: string[]
  sprint_id: number | null
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

// Only the fields that differ from what the form opened with. An emptied
// optional field is null, which the server reads as "empty this".
export function buildTaskPatch(opened: TaskFormValues, current: TaskFormValues, openedUpdatedAt: string): TaskPatchBody | null {
  const patch: TaskPatchBody = {}
  if (current.title !== opened.title) patch.title = current.title
  if (current.description !== opened.description) patch.description = current.description
  if (current.status !== opened.status) patch.status = current.status
  if (current.priority !== opened.priority) patch.priority = current.priority
  if (current.assignee_id !== opened.assignee_id) patch.assignee_id = current.assignee_id || null
  if (current.points !== opened.points) patch.points = current.points
  if (current.sprint_id !== opened.sprint_id) patch.sprint_id = current.sprint_id
  if (!sameList(current.labels, opened.labels)) patch.labels = current.labels.length ? current.labels : null
  if (Object.keys(patch).length === 0) return null
  patch.expected_updated_at = openedUpdatedAt
  return patch
}

export const FORM_FIELDS: (keyof TaskFormValues)[] = [
  'title', 'description', 'status', 'priority', 'assignee_id', 'points', 'labels', 'sprint_id',
]

// Whether two values of one form field are the same (labels by content).
export function sameValue(a: TaskFormValues[keyof TaskFormValues], b: TaskFormValues[keyof TaskFormValues]): boolean {
  return Array.isArray(a) && Array.isArray(b) ? sameList(a, b) : a === b
}

// After a conflict: the server's values become the new starting point, with
// the user's edits laid over them. A field the user changed keeps the user's
// value; one the user left alone takes the server's. A field both changed
// (to different values) keeps the user's value and is named in clashes.
export function rebaseForm(
  opened: TaskFormValues,
  current: TaskFormValues,
  server: TaskFormValues,
): { values: TaskFormValues; clashes: (keyof TaskFormValues)[] } {
  const values = { ...server }
  const clashes: (keyof TaskFormValues)[] = []
  for (const k of FORM_FIELDS) {
    if (sameValue(current[k], opened[k])) continue
    ;(values as Record<keyof TaskFormValues, unknown>)[k] = current[k]
    if (!sameValue(server[k], opened[k]) && !sameValue(server[k], current[k])) clashes.push(k)
  }
  return { values, clashes }
}
