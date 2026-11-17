import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import { useRoute } from './useRoute'

afterEach(() => {
  window.history.replaceState({}, '', '/')
})

describe('useRoute', () => {
  test('starts from the current path', () => {
    window.history.replaceState({}, '', '/p/DM/DM-001')
    const { result } = renderHook(() => useRoute())
    expect(result.current[0]).toEqual({ projectId: 'DM', ticketId: 'DM-001' })
  })

  test('popstate (the back button) updates the route', () => {
    window.history.replaceState({}, '', '/p/DM/DM-001')
    const { result } = renderHook(() => useRoute())

    act(() => {
      window.history.pushState({}, '', '/p/AB')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(result.current[0]).toEqual({ projectId: 'AB', ticketId: null })
  })

  test('navigate pushes a new history entry by default', () => {
    const { result } = renderHook(() => useRoute())
    const before = window.history.length

    act(() => {
      result.current[1]({ projectId: 'DM', ticketId: 'DM-002' })
    })

    expect(window.location.pathname).toBe('/p/DM/DM-002')
    expect(result.current[0]).toEqual({ projectId: 'DM', ticketId: 'DM-002' })
    expect(window.history.length).toBe(before + 1)
  })

  test('navigate with replace does not add a history entry', () => {
    const { result } = renderHook(() => useRoute())
    const before = window.history.length

    act(() => {
      result.current[1]({ projectId: 'DM', ticketId: 'DM-003' }, { replace: true })
    })

    expect(window.location.pathname).toBe('/p/DM/DM-003')
    expect(result.current[0]).toEqual({ projectId: 'DM', ticketId: 'DM-003' })
    expect(window.history.length).toBe(before)
  })

  test('navigate to the URL already shown adds no history entry', () => {
    window.history.replaceState({}, '', '/p/DM/DM-004')
    const { result } = renderHook(() => useRoute())
    const before = window.history.length
    const push = vi.spyOn(window.history, 'pushState')
    const replace = vi.spyOn(window.history, 'replaceState')

    act(() => {
      result.current[1]({ projectId: 'DM', ticketId: 'DM-004' })
      result.current[1]({ projectId: 'DM', ticketId: 'DM-004' }, { replace: true })
    })

    expect(push).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(window.history.length).toBe(before)
    expect(result.current[0]).toEqual({ projectId: 'DM', ticketId: 'DM-004' })
    push.mockRestore()
    replace.mockRestore()
  })

  test('removes its popstate listener on unmount', () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => useRoute())
    unmount()
    expect(remove).toHaveBeenCalledWith('popstate', expect.any(Function))
    remove.mockRestore()
  })
})
