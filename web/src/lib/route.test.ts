import { formatRoute, parseRoute } from './route'

describe('parseRoute', () => {
  test('the root has no project and no ticket', () => {
    expect(parseRoute('/')).toEqual({ projectId: null, ticketId: null })
  })

  test('a project path', () => {
    expect(parseRoute('/p/DM')).toEqual({ projectId: 'DM', ticketId: null })
  })

  test('a project and ticket path', () => {
    expect(parseRoute('/p/DM/DM-001')).toEqual({ projectId: 'DM', ticketId: 'DM-001' })
  })

  test('IDs are upper-cased', () => {
    expect(parseRoute('/p/dm/dm-001')).toEqual({ projectId: 'DM', ticketId: 'DM-001' })
  })

  test('a malformed escape is no project rather than an error', () => {
    expect(parseRoute('/p/%E0%A4%A')).toEqual({ projectId: null, ticketId: null })
  })

  test('/sync and other unknown paths have no project or ticket', () => {
    expect(parseRoute('/sync')).toEqual({ projectId: null, ticketId: null })
    expect(parseRoute('/p')).toEqual({ projectId: null, ticketId: null })
    expect(parseRoute('/p/DM/DM-001/extra')).toEqual({ projectId: null, ticketId: null })
  })
})

describe('formatRoute', () => {
  test('no project and no ticket is the root', () => {
    expect(formatRoute({ projectId: null, ticketId: null })).toBe('/')
  })

  test('a ticket without a project is the root', () => {
    expect(formatRoute({ projectId: null, ticketId: 'DM-001' })).toBe('/')
  })

  test('a project formats as /p/ID', () => {
    expect(formatRoute({ projectId: 'DM', ticketId: null })).toBe('/p/DM')
  })

  test('a project and ticket format as /p/ID/TICKET', () => {
    expect(formatRoute({ projectId: 'DM', ticketId: 'DM-001' })).toBe('/p/DM/DM-001')
  })

  test('round trips through parseRoute', () => {
    for (const route of [
      { projectId: null, ticketId: null },
      { projectId: 'DM', ticketId: null },
      { projectId: 'DM', ticketId: 'DM-001' },
    ]) {
      expect(parseRoute(formatRoute(route))).toEqual(route)
    }
  })
})
