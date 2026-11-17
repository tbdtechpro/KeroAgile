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
})
