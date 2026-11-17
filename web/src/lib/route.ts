// URL routes for the board: /, /p/<project>, /p/<project>/<ticket>.
// Anything else (including /sync, which the server also serves) has no
// project and no ticket.

export type Route = { projectId: string | null; ticketId: string | null }

const empty: Route = { projectId: null, ticketId: null }

// A malformed escape (%E0 alone) is not a route, not an exception.
function segment(s: string): string | null {
  try {
    return decodeURIComponent(s).toUpperCase()
  } catch {
    return null
  }
}

export function parseRoute(pathname: string): Route {
  const parts = pathname.replace(/\/+$/, '').split('/')
  // ['', 'p', 'DM'] or ['', 'p', 'DM', 'DM-001']; the root is ['']
  if (parts[0] !== '') return empty
  if (parts.length === 1) return empty
  if (parts[1] !== 'p' || parts.length > 4 || parts.length < 3) return empty
  const projectId = segment(parts[2])
  if (!projectId) return empty
  if (parts.length === 3) return { projectId, ticketId: null }
  const ticketId = segment(parts[3])
  if (!ticketId) return empty
  return { projectId, ticketId }
}

export function formatRoute(r: Route): string {
  if (!r.projectId) return '/'
  const base = `/p/${encodeURIComponent(r.projectId)}`
  return r.ticketId ? `${base}/${encodeURIComponent(r.ticketId)}` : base
}
