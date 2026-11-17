import { ApiError } from './errors'

// One retry for network and server failures; a 4xx (401, 409, 404...) will not
// change by asking again.
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false
  return failureCount < 1
}
