const SAFE = /^(https?:|mailto:)/i

// safeHref returns the URL when it is http, https or mailto, else null.
// Control characters and spaces are stripped first, as a browser would, so
// "java\tscript:" cannot slip through; the original is returned unchanged.
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null
  // eslint-disable-next-line no-control-regex
  const cleaned = url.replace(/[\u0000- \u007f-\u009f]/g, '')
  return SAFE.test(cleaned) ? url : null
}
