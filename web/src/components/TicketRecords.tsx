import { useEffect, useState } from 'react'
import type { Task } from '../api/types'
import { useAddNote } from '../api/queries'
import FileList from './FileList'
import { safeHref } from '../lib/safeHref'
import Markdown from './Markdown'
import FilePreview from './FilePreview'

const label = 'text-xs mb-1'
const muted = { color: 'var(--ka-muted)' }

// TicketRecords shows what has accumulated on a ticket: its notes (with a box
// to add one), links and files. Listings leave these out, so `task` is the
// ticket as read in full; until it arrives the lists are empty.
export default function TicketRecords({
  task,
  onToast,
  onDraft,
}: {
  task: Task
  onToast: (msg: string, type: 'success' | 'error') => void
  /** The note box holds unsent text (true) or not. */
  onDraft?: (taskId: string, has: boolean) => void
}) {
  const notes = task.notes ?? []
  const files = task.artifacts ?? []
  const links = task.links ?? []

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className={label} style={muted}>Notes{notes.length > 0 ? ` (${notes.length})` : ''}</p>
        <ol className="flex flex-col gap-2">
          {notes.map(n => (
            <li key={n.id} className="text-sm">
              <p className="text-xs" style={muted}>
                {new Date(n.created_at).toLocaleString()}
                {n.author_id && <span style={{ color: 'var(--ka-accent-lt)' }}> · @{n.author_id}</span>}
              </p>
              <Markdown text={n.body} />
            </li>
          ))}
        </ol>
        <NoteBox key={task.id} taskId={task.id} onToast={onToast} onDraft={onDraft} />
      </div>
      {links.length > 0 && (
        <div>
          <p className={label} style={muted}>Links ({links.length})</p>
          <ul className="flex flex-col gap-1">
            {links.map(l => {
              const ref = l.kind === 'commit' ? l.ref.slice(0, 7) : l.kind === 'pr' ? `#${l.ref}` : l.ref
              return (
                <li key={l.id} className="text-xs flex gap-2 items-baseline">
                  <span className="shrink-0 w-12" style={muted}>{l.kind}</span>
                  {safeHref(l.url) ? (
                    <a href={safeHref(l.url)!} target="_blank" rel="noopener noreferrer" className="shrink-0 underline" style={{ color: 'var(--ka-accent-lt)' }}>{ref}</a>
                  ) : (
                    <code className="shrink-0" style={{ color: 'var(--ka-accent-lt)' }}>{ref}</code>
                  )}
                  <span className="truncate" style={{ color: l.state === 'superseded' ? 'var(--ka-muted)' : 'var(--ka-text)' }} title={l.title}>{l.title}</span>
                  {l.state && <span className="shrink-0" style={{ color: l.state === 'merged' ? 'var(--ka-green)' : 'var(--ka-muted)' }}>{l.state}</span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {files.length > 0 && (
        <div>
          <p className={label} style={muted}>Files ({files.length})</p>
          <FileList files={files} onToast={onToast} renderExtra={a => <FilePreview file={a} />} />
        </div>
      )}
    </div>
  )
}

// The inline note box: Enter adds the note, Shift+Enter starts a new line.
// Keyed by ticket, so a draft never carries over to another ticket.
function NoteBox({
  taskId,
  onToast,
  onDraft,
}: {
  taskId: string
  onToast: (msg: string, type: 'success' | 'error') => void
  onDraft?: (taskId: string, has: boolean) => void
}) {
  const addNote = useAddNote()
  const [draft, setDraft] = useState('')
  const has = draft !== ''

  // Tell the page while there is unsent text, so it keeps this ticket on show.
  useEffect(() => {
    if (!onDraft) return
    onDraft(taskId, has)
    return () => onDraft(taskId, false)
  }, [onDraft, taskId, has])

  async function submit() {
    const body = draft.trim()
    if (!body || addNote.isPending) return
    try {
      await addNote.mutateAsync({ taskId, body })
      setDraft('')
    } catch (e) {
      onToast(e instanceof Error ? `Could not add the note: ${e.message}` : 'Could not add the note', 'error')
    }
  }

  return (
    <form
      className="mt-2"
      onSubmit={e => {
        e.preventDefault()
        submit()
      }}
    >
      <textarea
        id="note-box"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        placeholder="Add a note (Enter saves, Shift+Enter for a new line)"
        aria-label="Add a note"
        rows={2}
        className="w-full text-sm rounded px-2 py-1 border"
        style={{ background: 'var(--ka-bg)', borderColor: 'var(--ka-border)', color: 'var(--ka-text)' }}
      />
      <button
        type="submit"
        disabled={addNote.isPending || draft.trim() === ''}
        className="mt-1 text-xs px-2 py-1 rounded disabled:opacity-40"
        style={{ background: 'var(--ka-accent)', color: 'white' }}
      >
        {addNote.isPending ? 'Adding…' : 'Add note'}
      </button>
    </form>
  )
}
