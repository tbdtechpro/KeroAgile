/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

// (Vitest stubs CSS imports, even ?raw, so the stylesheet is read from disk;
// the tests run from web/.)
const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf8')

// Colours come from the --ka-* variables in index.css, so the panels follow
// one palette; these files once carried their own hex codes and light-theme
// classes.
const sources = import.meta.glob<string>('../components/*.tsx', { query: '?raw', import: 'default', eager: true })
const src = (name: string) => sources[`../components/${name}`]

const PALETTE = ['Markdown.tsx', 'TicketDeps.tsx', 'FilePreview.tsx', 'UnfiledFiles.tsx', 'TaskDetail.tsx', 'TicketRecords.tsx', 'SyncStatus.tsx']

describe('colours are the palette variables', () => {
  test.each(PALETTE)('%s has no hex colours', f => {
    expect(src(f)).toBeTruthy()
    expect(src(f).match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull()
  })

  test('the sync state in the dark status bar uses no light-theme classes', () => {
    expect(src('SyncStatus.tsx')).not.toMatch(/\b(bg|text|border)-(red|yellow)-\d+/)
  })

  test('the variables they use are defined', () => {
    for (const f of PALETTE) {
      for (const [, name] of src(f).matchAll(/var\((--ka-[a-z-]+)\)/g)) expect(css).toContain(`${name}:`)
    }
  })
})
