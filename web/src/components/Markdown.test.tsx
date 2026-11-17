import { describe, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import Markdown from './Markdown'

describe('Markdown', () => {
  test('renders bold as strong', () => {
    const { container } = render(<Markdown text="**bold**" />)
    expect(container.querySelector('strong')?.textContent).toBe('bold')
  })

  test('shows raw html as text, never as an element', () => {
    const { container } = render(<Markdown text="<script>alert(1)</script>" />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('alert(1)')
  })

  test('a javascript: link has no anchor', () => {
    const { container } = render(<Markdown text="[x](javascript:alert(1))" />)
    expect(container.querySelector('a')).toBeNull()
    expect(screen.getByText('x')).toBeInTheDocument()
  })

  test('an https link opens in a new tab safely', () => {
    const { container } = render(<Markdown text="[x](https://example.com)" />)
    const a = container.querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  test('a mailto link is kept', () => {
    const { container } = render(<Markdown text="[mail](mailto:a@example.com)" />)
    expect(container.querySelector('a')?.getAttribute('href')).toBe('mailto:a@example.com')
  })

  test('renders a GFM table', () => {
    const { container } = render(<Markdown text={'| a | b |\n|---|---|\n| 1 | 2 |'} />)
    expect(container.querySelector('table')).not.toBeNull()
  })

  test.each([
    ['data:', '[x](data:text/html,hi)'],
    ['vbscript:', '[x](vbscript:msgbox(1))'],
    ['tab-obfuscated', '[x](java\tscript:alert(1))'],
    ['newline-obfuscated', '[x](<java\nscript:alert(1)>)'],
    ['reference-style', '[x][r]\n\n[r]: javascript:alert(1)'],
  ])('%s link has no anchor', (_n, src) => {
    const { container } = render(<Markdown text={src} />)
    expect(container.querySelector('a')).toBeNull()
  })

  test('an image with a javascript: source renders no img and no anchor', () => {
    const { container } = render(<Markdown text="![x](javascript:alert(1))" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })

  test('a bare autolink becomes a safe anchor', () => {
    const { container } = render(<Markdown text="see https://example.com now" />)
    const a = container.querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://example.com')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  test('an img tag with onerror is text, not an element', () => {
    const { container } = render(<Markdown text="<img src=x onerror=alert(1)>" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('onerror')
  })

  test('a link title is not an attribute', () => {
    const { container } = render(<Markdown text={'[x](https://example.com "x onmouseover=alert(1)")'} />)
    const a = container.querySelector('a')!
    expect(a.getAttribute('onmouseover')).toBeNull()
    expect(a.getAttribute('title')).toBeNull()
  })

  test('single line breaks are kept', () => {
    const { container } = render(<Markdown text={'line one\nline two'} />)
    expect(container.querySelector('br')).not.toBeNull()
  })
})
