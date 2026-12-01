import { describe, expect, test } from 'vitest'
import { shouldRetry } from './retry'
import { ApiError, ConflictError, UnauthorizedError } from './errors'

describe('shouldRetry', () => {
  test('never retries a client error', () => {
    expect(shouldRetry(0, new UnauthorizedError('x'))).toBe(false)
    expect(shouldRetry(0, new ConflictError('x'))).toBe(false)
    expect(shouldRetry(0, new ApiError(404, 'x'))).toBe(false)
  })
  test('retries a server error once', () => {
    expect(shouldRetry(0, new ApiError(500, 'x'))).toBe(true)
    expect(shouldRetry(1, new ApiError(503, 'x'))).toBe(false)
  })
  test('retries a network failure once', () => {
    expect(shouldRetry(0, new TypeError('fetch failed'))).toBe(true)
    expect(shouldRetry(1, new TypeError('fetch failed'))).toBe(false)
  })
})
