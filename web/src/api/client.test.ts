import { afterEach, describe, expect, test, vi } from 'vitest'
import { api, getToken, setToken, setUnauthorizedHandler } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  setUnauthorizedHandler(() => {})
  localStorage.clear()
})

const unauthorized = () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })

describe('a 401', () => {
  test('ends the session it was sent with', async () => {
    setToken('old')
    const ended = vi.fn()
    setUnauthorizedHandler(ended)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()))
    await expect(api.listProjects()).rejects.toThrow(/session ended/)
    expect(getToken()).toBeNull()
    expect(ended).toHaveBeenCalled()
  })

  test('that arrives after signing in again leaves the new session alone', async () => {
    setToken('old')
    const ended = vi.fn()
    setUnauthorizedHandler(ended)
    let answer: (r: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(r => { answer = r })))
    const pending = api.listProjects()
    setToken('fresh')
    answer(unauthorized())
    await expect(pending).rejects.toThrow()
    expect(getToken()).toBe('fresh')
    expect(ended).not.toHaveBeenCalled()
  })
})
