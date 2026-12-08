import type { ReactNode } from 'react'

/** The top bar: the app's name, the open project's name, and the page links. */
export default function AppHeader({ title, children }: { title?: string | null; children?: ReactNode }) {
  return (
    <header
      className="flex items-center gap-4 px-4 shrink-0 min-w-0"
      style={{ background: 'var(--ka-accent)', height: '48px' }}
    >
      <span className="font-bold text-white shrink-0">⬡ KeroAgile</span>
      {title && (
        <span data-testid="header-title" className="text-white truncate min-w-0">{title}</span>
      )}
      <div className="ml-auto shrink-0">{children}</div>
    </header>
  )
}
