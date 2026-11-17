import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import type { Artifact, Task } from '../api/types'

vi.mock('../api/client', () => ({ api: { artifactURL: vi.fn() } }))
import { api } from '../api/client'
import FilePreview from './FilePreview'
import TicketRecords from './TicketRecords'

const mocked = vi.mocked(api)
const file = (extra: Partial<Artifact> = {}): Artifact => ({
  id: 5, project_id: 'DM', task_id: 'DM-001', kind: 'image', name: 'shot.png', media_type: 'image/png',
  sha256: 'a'.repeat(64), size: 2048, origin: 'attach', created_at: '2026-01-01T00:00:00Z', where: 'here', ...extra,
})

beforeEach(() => {
  vi.resetAllMocks()
  let n = 0
  mocked.artifactURL.mockImplementation(async () => ({ url: `/u${++n}?exp=1&sig=x` }))
})
afterEach(() => vi.useRealTimers())

describe('FilePreview', () => {
  test('an error fetches one fresh signed URL and retries with it', async () => {
    render(<FilePreview file={file({ id: 6, name: 'v.mp4', media_type: 'video/mp4', kind: 'video' })} />)
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull())
    expect(document.querySelector('video')!.getAttribute('src')).toBe('/u1?exp=1&sig=x')
    fireEvent.error(document.querySelector('video')!)
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src')).toBe('/u2?exp=1&sig=x'))
    expect(mocked.artifactURL).toHaveBeenCalledTimes(2)
    fireEvent.error(document.querySelector('video')!)
    await screen.findByText(/could not be played/)
    expect(mocked.artifactURL).toHaveBeenCalledTimes(2)
  })

  test('a link that expires again after a good load is refreshed again', async () => {
    render(<FilePreview file={file({ id: 6, name: 'v.mp4', media_type: 'video/mp4', kind: 'video' })} />)
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull())
    const video = () => document.querySelector('video')!
    fireEvent.error(video())
    await waitFor(() => expect(video().getAttribute('src')).toBe('/u2?exp=1&sig=x'))
    fireEvent.loadedData(video())
    // Ten minutes later the second link has expired too.
    fireEvent.error(video())
    await waitFor(() => expect(video().getAttribute('src')).toBe('/u3?exp=1&sig=x'))
    expect(screen.queryByText(/could not be played/)).not.toBeInTheDocument()
  })

  test('another file starts with its own retry', async () => {
    const { rerender } = render(<FilePreview file={file({ id: 6, name: 'v.mp4', media_type: 'video/mp4', kind: 'video' })} />)
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull())
    fireEvent.error(document.querySelector('video')!)
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src')).toBe('/u2?exp=1&sig=x'))
    rerender(<FilePreview file={file({ id: 7, name: 'w.mp4', media_type: 'video/mp4', kind: 'video' })} />)
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src')).toBe('/u3?exp=1&sig=x'))
    fireEvent.error(document.querySelector('video')!)
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src')).toBe('/u4?exp=1&sig=x'))
  })

  test('opening the viewer after the link has aged fetches a fresh one', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(1_000_000)
    render(<FilePreview file={file()} />)
    const thumb = await screen.findByAltText('shot.png')
    now.mockReturnValue(1_000_000 + 9 * 60_000)
    fireEvent.click(thumb.closest('button')!)
    const dialog = await screen.findByRole('dialog')
    expect(mocked.artifactURL).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(dialog.querySelector('img')!.getAttribute('src')).toBe('/u2?exp=1&sig=x'))
    now.mockRestore()
  })

  test('viewer: Tab stays inside, click outside closes, focus returns to the thumbnail', async () => {
    const user = userEvent.setup()
    render(<FilePreview file={file()} />)
    const thumbBtn = (await screen.findByAltText('shot.png')).closest('button')!
    await user.click(thumbBtn)
    const dialog = await screen.findByRole('dialog')
    await user.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
    await user.tab({ shift: true })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.click(dialog.querySelector('img')!)
    expect(screen.queryByRole('dialog')).not.toBeNull()
    await user.click(dialog)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(thumbBtn)
  })

  test('viewer does not re-run its focus handling when the parent re-renders', async () => {
    render(<FilePreview file={file()} />)
    const thumbBtn = (await screen.findByAltText('shot.png')).closest('button')!
    thumbBtn.focus()
    fireEvent.click(thumbBtn)
    const dialog = await screen.findByRole('dialog')
    const close = screen.getByRole('button', { name: /close/i })
    close.focus()
    act(() => { /* a re-render */ })
    expect(document.activeElement).toBe(close)
    expect(dialog).toBeInTheDocument()
  })
})

const renderRecords = (t: Task) =>
  render(<QueryClientProvider client={new QueryClient()}><TicketRecords task={t} onToast={vi.fn()} /></QueryClientProvider>)

describe('TicketRecords links', () => {
  const task = (url: string): Task => ({
    id: 'DM-001', project_id: 'DM', title: 't', description: '', status: 'todo', priority: 'medium', sprint_id: null,
    assignee_id: null, labels: null, blockers: null, blocking: null, branch: '', points: null, pr_number: null,
    pr_merged: false, created_at: '', updated_at: '',
    links: [{ id: 1, task_id: 'DM-001', kind: 'branch', repo: '', ref: 'feat/x', url, title: 'a link', state: '' }],
  } as unknown as Task)

  test('a javascript: link url is plain text', () => {
    const { container } = renderRecords(task('javascript:alert(1)'))
    expect(container.querySelector('a')).toBeNull()
    expect(screen.getByText('feat/x')).toBeInTheDocument()
  })
  test('an https link url is an anchor', () => {
    const { container } = renderRecords(task('https://example.com/x'))
    expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer')
  })
})
