import { useCallback, useEffect, useState } from 'react'
import { formatRoute, parseRoute, type Route } from '../lib/route'

export type NavigateOptions = { replace?: boolean }

// The current route, read from the address bar. Navigating writes the URL
// with history.pushState (or replaceState); the back and forward buttons
// fire popstate, which re-reads it.
export function useRoute(): [Route, (r: Route, opts?: NavigateOptions) => void] {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname))

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((r: Route, opts?: NavigateOptions) => {
    const url = formatRoute(r)
    // Already there: a second entry would make Back appear to do nothing.
    if (url === window.location.pathname) return
    if (opts?.replace) {
      window.history.replaceState(null, '', url)
    } else {
      window.history.pushState(null, '', url)
    }
    setRoute(parseRoute(url))
  }, [])

  return [route, navigate]
}
