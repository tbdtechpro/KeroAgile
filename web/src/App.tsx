import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { getToken, clearToken, setUnauthorizedHandler } from './api/client'
import { shouldRetry } from './api/retry'
import LoginPage from './pages/LoginPage'
import BoardPage from './pages/BoardPage'
import SyncSettingsPage from './pages/SyncSettingsPage'
import AppHeader from './components/AppHeader'
import ErrorBoundary from './components/ErrorBoundary'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetry,
      staleTime: 30_000,
    },
  },
})

function AppShell() {
  const [authed, setAuthed] = useState(() => !!getToken())
  const [page, setPage] = useState<'board' | 'sync'>('board')

  const [expired, setExpired] = useState(false)

  useEffect(() => {
    setUnauthorizedHandler(() => setExpired(true))
    return () => setUnauthorizedHandler(() => {})
  }, [])

  function handleLogin() {
    setAuthed(true)
    if (expired) {
      setExpired(false)
      queryClient.invalidateQueries()
    }
  }

  function handleLogout() {
    clearToken()
    queryClient.clear()
    setAuthed(false)
  }

  if (!authed) {
    return <LoginPage onLogin={handleLogin} />
  }

  const nav = (
    <nav className="flex items-center gap-4">
      <button
        onClick={() => setPage('board')}
        className={`text-xs transition-opacity ${page === 'board' ? 'text-white' : 'text-white opacity-60 hover:opacity-100'}`}
      >
        Board
      </button>
      <button
        onClick={() => setPage('sync')}
        className={`text-xs transition-opacity ${page === 'sync' ? 'text-white' : 'text-white opacity-60 hover:opacity-100'}`}
      >
        Sync
      </button>
      <button
        onClick={handleLogout}
        className="text-xs text-white opacity-70 hover:opacity-100 transition-opacity"
      >
        Sign out
      </button>
    </nav>
  )

  return (
    <div className="flex flex-col h-screen">
      {/* The board page draws the header itself, with the open project's name;
          if the page fails as a whole, the boundary keeps a header so Sync and
          Sign out stay usable. (A ticket that fails blanks only the detail.) */}
      {page === 'board' ? (
        <ErrorBoundary key="board" before={<AppHeader>{nav}</AppHeader>}>
          <BoardPage nav={nav} />
        </ErrorBoundary>
      ) : (
        <>
          <AppHeader>{nav}</AppHeader>
          <ErrorBoundary key="sync"><SyncSettingsPage /></ErrorBoundary>
        </>
      )}

      {expired && (
        <div className="fixed inset-0 z-[100] overflow-auto" role="dialog" aria-modal="true" style={{ background: 'var(--ka-bg)' }}>
          <p className="text-center text-sm pt-8" style={{ color: 'var(--ka-muted)' }}>Your session ended; sign in again.</p>
          <LoginPage onLogin={handleLogin} />
        </div>
      )}
    </div>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
    </QueryClientProvider>
  )
}
