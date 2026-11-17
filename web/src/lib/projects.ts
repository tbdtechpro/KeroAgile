import type { Project } from '../api/types'

/** Which tickets the board shows, by sprint. */
export type SprintFilter =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'mine' }
  | { kind: 'sprint'; id: number }

/**
 * Projects by name (case-insensitive, then ID), narrowed to those whose name or
 * ID contains the query. Returns a new array.
 */
export function sortAndFilterProjects(projects: Project[], query: string): Project[] {
  const q = query.trim().toLowerCase()
  return projects
    .filter(p => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id))
}
