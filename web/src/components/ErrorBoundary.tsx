import { Component, type ErrorInfo, type ReactNode } from 'react'

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error) || 'Unknown error'
}

/** What failed and why, with a Retry button; shown instead of an empty view. */
export function LoadError({ title, error, onRetry }: { title: string; error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="p-4 text-sm flex flex-col gap-2 items-start">
      <p className="font-bold" style={{ color: 'var(--ka-red)' }}>{title}</p>
      <p className="break-words max-w-full" style={{ color: 'var(--ka-muted)' }}>{messageOf(error)}</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1 rounded text-xs"
        style={{ background: 'var(--ka-accent)', color: 'white' }}
      >
        Retry
      </button>
    </div>
  )
}

type State = { error: unknown }
type Props = {
  children: ReactNode
  /** What the fallback says failed. */
  title?: string
  /** Shown above the fallback (the page header, so the links stay usable). */
  before?: ReactNode
}

/**
 * Catches a part of the page that throws while rendering, so it alone is
 * replaced by the error. Give it a `key` to start afresh when what it shows
 * changes (the detail panel is keyed by the ticket).
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error ?? new Error('Unknown error') }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('page failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <>
          {this.props.before}
          <LoadError
            title={this.props.title ?? 'This page failed to show.'}
            error={this.state.error}
            onRetry={() => this.setState({ error: null })}
          />
        </>
      )
    }
    return this.props.children
  }
}
