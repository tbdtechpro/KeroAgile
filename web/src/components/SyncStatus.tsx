import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { tint } from '../lib/colour'

// The sync state, in the status bar: shown only when a synced project cannot
// reach its primary. Dark-theme colours, as the rest of the bar.
export function SyncStatus() {
  const { data } = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: api.getSyncStatus,
    refetchInterval: 10_000,
  })

  if (!data || data.state === 'online' || data.state === 'standalone') return null
  const offline = data.state === 'offline'
  const colour = offline ? 'var(--ka-red)' : 'var(--ka-yellow)'

  return (
    <div
      className="flex items-center gap-2 text-xs px-2 py-0.5 rounded border shrink-0"
      style={{ color: colour, borderColor: tint(colour, 40), background: tint(colour, 10) }}
    >
      <span className="inline-block w-2 h-2 rounded-full" style={{ background: colour }} />
      {offline ? 'Primary server unreachable — synced projects are read-only' : 'Reconnecting to primary...'}
    </div>
  )
}
