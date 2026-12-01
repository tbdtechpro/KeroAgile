import { describe, expect, test } from 'vitest'
import { sortAndFilterProjects } from './projects'
import type { Project } from '../api/types'

const p = (id: string, name: string) => ({ id, name }) as Project

describe('sortAndFilterProjects', () => {
  const list = [p('ZZ', 'alpha'), p('AA', 'Beta')]

  test('sorts by name, ignoring case', () => {
    expect(sortAndFilterProjects(list, '').map(x => x.name)).toEqual(['alpha', 'Beta'])
  })

  test('breaks name ties by id', () => {
    const tied = [p('B2', 'same'), p('A1', 'Same')]
    expect(sortAndFilterProjects(tied, '').map(x => x.id)).toEqual(['A1', 'B2'])
  })

  test('query matches the name, case-insensitively', () => {
    expect(sortAndFilterProjects(list, 'be').map(x => x.name)).toEqual(['Beta'])
  })

  test('query matches the id', () => {
    expect(sortAndFilterProjects(list, 'zz').map(x => x.name)).toEqual(['alpha'])
  })

  test('does not change its input', () => {
    sortAndFilterProjects(list, '')
    expect(list.map(x => x.id)).toEqual(['ZZ', 'AA'])
  })
})
