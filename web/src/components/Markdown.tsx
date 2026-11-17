import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { safeHref } from '../lib/safeHref'

// Only http, https and mailto become links; anything else (javascript:, data:,
// relative paths) is shown as its text. Images are never fetched: their alt
// text is shown instead. Raw HTML in the source is not interpreted (there is
// no rehype-raw), so it appears as text.
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="ka-md text-sm break-words" style={{ color: 'var(--ka-text)' }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        urlTransform={url => safeHref(url) ?? ''}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'var(--ka-accent-lt)' }}>
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="overflow-x-auto my-2">
              <table className="text-xs border-collapse">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border px-2 py-1 text-left" style={{ borderColor: 'var(--ka-border)' }}>{children}</th>,
          td: ({ children }) => <td className="border px-2 py-1" style={{ borderColor: 'var(--ka-border)' }}>{children}</td>,
          p: ({ children }) => <p className="my-1">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 my-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 my-1">{children}</ol>,
          code: ({ children }) => <code className="px-1 rounded" style={{ background: 'var(--ka-bg)' }}>{children}</code>,
          pre: ({ children }) => <pre className="p-2 rounded overflow-auto my-1 text-xs" style={{ background: 'var(--ka-bg)' }}>{children}</pre>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
