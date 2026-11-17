import { afterEach, describe, expect, test, vi } from 'vitest'
import { copyText, copyMessage } from './copy'

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true })
}

afterEach(() => {
  setClipboard(undefined)
  document.getElementById('ka-copy-field')?.remove()
})

describe('copyText', () => {
  test('writes to the clipboard when the browser offers it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboard({ writeText })
    await expect(copyText('DM-002')).resolves.toBe('copied')
    expect(writeText).toHaveBeenCalledWith('DM-002')
    expect(document.getElementById('ka-copy-field')).toBeNull()
  })

  test('without a clipboard (plain http), selects the text in a read-only field', async () => {
    setClipboard(undefined)
    await expect(copyText('DM-002')).resolves.toBe('selected')
    const field = document.getElementById('ka-copy-field') as HTMLInputElement
    expect(field).not.toBeNull()
    expect(field.readOnly).toBe(true)
    expect(field.value).toBe('DM-002')
    expect(document.activeElement).toBe(field)
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe('DM-002'.length)
  })

  test('a refused clipboard write falls back to selecting', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) })
    await expect(copyText('DM-003')).resolves.toBe('selected')
    expect((document.getElementById('ka-copy-field') as HTMLInputElement).value).toBe('DM-003')
  })

  test('the field goes away when it loses focus', async () => {
    setClipboard(undefined)
    await copyText('DM-002')
    const field = document.getElementById('ka-copy-field') as HTMLInputElement
    field.blur()
    expect(document.getElementById('ka-copy-field')).toBeNull()
  })

  test('once the user copies, focus goes back where it was and the field goes', async () => {
    setClipboard(undefined)
    const panel = document.createElement('div')
    panel.tabIndex = 0
    document.body.appendChild(panel)
    panel.focus()
    await copyText('DM-002')
    const field = document.getElementById('ka-copy-field') as HTMLInputElement
    expect(document.activeElement).toBe(field)
    field.dispatchEvent(new Event('copy', { bubbles: true }))
    await new Promise(r => setTimeout(r, 0))
    expect(document.activeElement).toBe(panel)
    expect(document.getElementById('ka-copy-field')).toBeNull()
    panel.remove()
  })

  test('a second copy replaces the field', async () => {
    setClipboard(undefined)
    await copyText('DM-002')
    await copyText('DM-004')
    const fields = document.querySelectorAll('#ka-copy-field')
    expect(fields).toHaveLength(1)
    expect((fields[0] as HTMLInputElement).value).toBe('DM-004')
  })
})

describe('copyMessage', () => {
  test('says what happened', () => {
    expect(copyMessage('DM-002', 'copied')).toEqual(['Copied DM-002', 'success'])
    expect(copyMessage('DM-002', 'selected')).toEqual(['Selected DM-002 — press Ctrl+C', 'info'])
  })
})
