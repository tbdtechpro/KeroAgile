import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import type { Artifact } from '../api/types'

const TEXT_KINDS = new Set(['script', 'log'])
const TEXT_LIMIT = 16 * 1024
const TEXT_LINES = 20
// Signed links last 10 minutes; one older than this is replaced before use.
const URL_MAX_AGE_MS = 8 * 60_000

const now = () => Date.now()

function previewable(a: Artifact): boolean {
  const t = a.media_type ?? ''
  return t.startsWith('image/') || t.startsWith('audio/') || t.startsWith('video/') || TEXT_KINDS.has(a.kind) || t.startsWith('text/')
}

// FilePreview shows an image thumbnail, an inline audio or video player, or
// the first lines of a log or script, as soon as the ticket is on show. It
// loads through a short-lived signed link, so the file is fetched (from the
// remote store if need be) only for a ticket someone opened. A file whose
// contents are unavailable shows nothing here.
export default function FilePreview({ file }: { file: Artifact }) {
  if (file.where === 'unavailable' || !previewable(file)) return null
  // Keyed by file: another file starts afresh, with its own retry.
  return <Viewer key={file.id} file={file} />
}

function Viewer({ file }: { file: Artifact }) {
  const [url, setUrl] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)
  const [urlAt, setUrlAt] = useState(0)
  const [retried, setRetried] = useState(false)
  const type = file.media_type ?? ''
  const isText = !type.startsWith('image/') && !type.startsWith('audio/') && !type.startsWith('video/')

  useEffect(() => {
    let cancelled = false
    api.artifactURL(file.id)
      .then(async ({ url }) => {
        if (cancelled) return
        if (!isText) {
          setUrlAt(now())
          setUrl(url)
          return
        }
        const res = await fetch(url, { headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` } })
        if (!res.ok) {
          const body = await res.json().catch(() => ({ error: res.statusText }))
          throw new Error(body.error ?? res.statusText)
        }
        const lines = (await res.text()).split('\n')
        const cut = lines.length > TEXT_LINES || file.size > TEXT_LIMIT
        if (!cancelled) setText(lines.slice(0, TEXT_LINES).join('\n') + (cut ? '\n… (download for the rest)' : ''))
      })
      .catch(e => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'could not load the file')
      })
    return () => {
      cancelled = true
    }
  }, [file.id, file.size, isText])

  // A link may have expired: ask for a new one, once, before giving up.
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const { url } = await api.artifactURL(file.id)
      setUrlAt(now())
      setUrl(url)
      return true
    } catch {
      return false
    }
  }, [file.id])

  const closeViewer = useCallback(() => setZoom(false), [])
  // A link that worked can still expire later: a good load re-arms the retry.
  const loaded = () => setRetried(false)

  const failed = (what: string) => () => {
    if (!retried) {
      setRetried(true)
      void refresh().then(ok => {
        if (!ok) setError(what)
      })
      return
    }
    setError(file.where === 'remote' ? `${what} — the file is stored on the remote, which may not be reachable now` : what)
  }

  async function openViewer() {
    if (now() - urlAt > URL_MAX_AGE_MS) await refresh()
    setZoom(true)
  }

  if (error) return <p className="text-xs mt-1" style={{ color: 'var(--ka-red)' }}>{error}</p>
  if (isText) {
    if (text === null) return <p className="text-xs mt-1" style={{ color: 'var(--ka-muted)' }}>Loading…</p>
    return (
      <pre
        className="text-xs mt-1 p-2 rounded overflow-auto max-h-64 whitespace-pre-wrap"
        style={{ background: 'var(--ka-bg)', color: 'var(--ka-text)' }}
      >
        {text}
      </pre>
    )
  }
  if (!url) return <p className="text-xs mt-1" style={{ color: 'var(--ka-muted)' }}>Loading…</p>
  if (type.startsWith('image/')) {
    const alt = file.note || file.name
    return (
      <>
        <button type="button" onClick={() => void openViewer()} aria-label={`Open ${file.name} full size`} className="mt-1 block">
          <img src={url} alt={alt} className="rounded" style={{ height: 96, maxWidth: '100%', objectFit: 'contain' }} onLoad={loaded} onError={failed('The image could not be loaded')} />
        </button>
        {zoom && <ImageViewer src={url} alt={alt} onClose={closeViewer} />}
      </>
    )
  }
  if (type.startsWith('audio/'))
    return <audio controls preload="metadata" src={url} className="mt-1 w-full" onLoadedData={loaded} onError={failed('The audio could not be played')} />
  return <video controls preload="metadata" src={url} className="mt-1 max-w-full rounded" onLoadedData={loaded} onError={failed('The video could not be played')} />
}

// A full-size image over the page. aria-modal makes the page's keys stand
// down; Escape or a click outside the image closes it and focus goes back.
function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  // Once per open: remember where focus was, take it, give it back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    closeBtn.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
      } else if (e.key === 'Tab') {
        // The close button is the only control: focus stays on it.
        e.preventDefault()
        closeBtn.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      before?.focus?.()
    }
  }, [])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.8)' }}
    >
      <button
        ref={closeBtn}
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute top-3 right-4 text-lg"
        style={{ color: 'white' }}
      >
        ✕
      </button>
      <img src={src} alt={alt} onClick={e => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
    </div>
  )
}
