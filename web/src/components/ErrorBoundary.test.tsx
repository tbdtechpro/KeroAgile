import { describe, expect, test, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ErrorBoundary from './ErrorBoundary'

const state = { fail: true }
function Flaky() {
  if (state.fail) throw new Error('render failed')
  return <p>all well</p>
}

describe('ErrorBoundary', () => {
  test('shows the error, keeps what comes before it, and Retry renders again', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.fail = true
    render(
      <ErrorBoundary title="This page failed to show." before={<nav>Sign out</nav>}>
        <Flaky />
      </ErrorBoundary>,
    )
    expect(screen.getByText('This page failed to show.')).toBeInTheDocument()
    expect(screen.getByText('render failed')).toBeInTheDocument()
    expect(screen.getByText('Sign out')).toBeInTheDocument()

    state.fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByText('all well')).toBeInTheDocument()
    quiet.mockRestore()
  })
})
