import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import type { Artifact } from '../api/types'

const TEXT_KINDS = new Set(['script', 'log'])
const TEXT_LIMIT = 16 * 1024
const TEXT_LINES = 20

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
  return <Viewer file={file} />
}

function Viewer({ file }: { file: Artifact }) {
  const [url, setUrl] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)
  const type = file.media_type ?? ''
  const isText = !type.startsWith('image/') && !type.startsWith('audio/') && !type.startsWith('video/')

  useEffect(() => {
    let cancelled = false
    api.artifactURL(file.id)
      .then(async ({ url }) => {
        if (cancelled) return
        if (!isText) {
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

  const failed = (what: string) => () =>
    setError(file.where === 'remote' ? `${what} — the file is stored on the remote, which may not be reachable now` : what)

  if (error) return <p className="text-xs mt-1" style={{ color: 'var(--ka-red)' }}>{error}</p>
  if (isText) {
    if (text === null) return <p className="text-xs mt-1" style={{ color: 'var(--ka-muted)' }}>Loading…</p>
    return (
      <pre
        className="text-xs mt-1 p-2 rounded overflow-auto max-h-64 whitespace-pre-wrap"
        style={{ background: '#0f172a', color: 'var(--ka-text)' }}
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
        <button type="button" onClick={() => setZoom(true)} aria-label={`Open ${file.name} full size`} className="mt-1 block">
          <img src={url} alt={alt} className="rounded" style={{ height: 96, maxWidth: '100%', objectFit: 'contain' }} onError={failed('The image could not be loaded')} />
        </button>
        {zoom && <ImageViewer src={url} alt={alt} onClose={() => setZoom(false)} />}
      </>
    )
  }
  if (type.startsWith('audio/'))
    return <audio controls preload="metadata" src={url} className="mt-1 w-full" onError={failed('The audio could not be played')} />
  return <video controls preload="metadata" src={url} className="mt-1 max-w-full rounded" onError={failed('The video could not be played')} />
}

// A full-size image over the page. aria-modal makes the page's keys stand
// down; Escape or a click outside the image closes it and focus goes back.
function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      before?.focus?.()
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      tabIndex={-1}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none"
      style={{ background: 'rgba(0,0,0,0.8)' }}
    >
      <img src={src} alt={alt} onClick={e => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
    </div>
  )
}
