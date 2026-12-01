import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useUnfiledArtifacts } from '../api/queries'
import FileList from './FileList'

const WIDTH = 320
const MAX_HEIGHT = 384
const MARGIN = 8

// Where the list goes: under the button if there is room, else above it,
// always inside the window.
function placeUnder(button: HTMLElement): CSSProperties {
  const r = button.getBoundingClientRect()
  const width = Math.min(WIDTH, window.innerWidth - 2 * MARGIN)
  const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN)
  const below = window.innerHeight - r.bottom - MARGIN
  const above = r.top - MARGIN
  if (below >= Math.min(MAX_HEIGHT, 200) || below >= above) {
    return { position: 'fixed', left, width, top: r.bottom + 4, maxHeight: Math.max(below - 4, 80) }
  }
  return { position: 'fixed', left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(MAX_HEIGHT, above - 4) }
}

// UnfiledFiles shows the files the sweep kept for a project that are on no
// ticket yet. Filing them is done from Claude or the CLI. The list opens over
// the page (not inside the sidebar, whose rows scroll), next to its button.
export default function UnfiledFiles({
  projectId,
  onToast,
}: {
  projectId: string | null
  onToast: (msg: string, type: 'success' | 'error') => void
}) {
  const { data: files = [] } = useUnfiledArtifacts(projectId)
  const [place, setPlace] = useState<CSSProperties | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const open = place !== null

  // Follow the button when the window changes size.
  useEffect(() => {
    if (!open) return
    const onResize = () => buttonRef.current && setPlace(placeUnder(buttonRef.current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])

  if (files.length === 0) return null
  return (
    <div className="mb-1">
      <button
        ref={buttonRef}
        type="button"
        onClick={e => setPlace(open ? null : placeUnder(e.currentTarget))}
        className="px-2 py-1 text-xs rounded transition-opacity opacity-70 hover:opacity-100"
        style={{ color: 'var(--ka-yellow)', background: 'var(--ka-surface)' }}
        aria-expanded={open}
      >
        Unfiled files ({files.length})
      </button>
      {open && createPortal(
        <div
          data-testid="unfiled-popover"
          className="z-40 overflow-y-auto rounded border p-3 shadow-lg text-xs"
          style={{ ...place, background: 'var(--ka-bg)', borderColor: 'var(--ka-border)' }}
        >
          <p className="text-xs mb-2" style={{ color: 'var(--ka-muted)' }}>
            Kept by the sweep, on no ticket. File them with <code>file_artifact</code> or{' '}
            <code>KeroAgile artifacts file</code>.
          </p>
          <FileList files={files} onToast={onToast} />
        </div>,
        document.body,
      )}
    </div>
  )
}
