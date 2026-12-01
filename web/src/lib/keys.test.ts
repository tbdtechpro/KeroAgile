import { describe, expect, test } from 'vitest'
import { keyAction, nextStatus, prevStatus, KEY_HELP, type Action } from './keys'

// A focused panel container, as the page marks them.
function panelBox(): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('data-panel', 'board')
  el.tabIndex = 0
  return el
}

const press = (key: string, target: EventTarget | null = panelBox(), extra: object = {}) =>
  ({ key, shiftKey: key.length === 1 && key !== key.toLowerCase(), target, ...extra })

describe('keyAction', () => {
  const map: [string, Action][] = [
    ['j', 'next'], ['ArrowDown', 'next'],
    ['k', 'prev'], ['ArrowUp', 'prev'],
    ['Enter', 'open'], ['Escape', 'back'],
    ['n', 'new'], ['e', 'edit'], ['a', 'note'],
    ['m', 'moveNext'], ['M', 'movePrev'],
    ['d', 'delete'], ['s', 'sprintAdd'], ['S', 'sprintRemove'],
    ['c', 'copy'], ['r', 'refresh'], ['/', 'filter'], ['z', 'toggleDone'], ['?', 'help'],
  ]
  test.each(map)('%s on the board is %s', (key, action) => {
    expect(keyAction(press(key), 'board')).toBe(action)
  })

  test('Tab and Shift+Tab move between panels from a panel container', () => {
    expect(keyAction({ key: 'Tab', shiftKey: false, target: panelBox() }, 'board')).toBe('focusNext')
    expect(keyAction({ key: 'Tab', shiftKey: true, target: panelBox() }, 'board')).toBe('focusPrev')
  })

  test("Tab from the page itself is the browser's (it reaches the header and every control)", () => {
    expect(keyAction({ key: 'Tab', shiftKey: false, target: document.body }, 'board')).toBeNull()
    expect(keyAction({ key: 'Tab', shiftKey: true, target: document.body }, 'detail')).toBeNull()
  })

  test("Tab from a button inside a panel is the browser's", () => {
    expect(keyAction({ key: 'Tab', shiftKey: false, target: document.createElement('button') }, 'detail')).toBeNull()
  })

  test.each(['input', 'textarea', 'select'])('keys typed in a %s are not board keys', tag => {
    const field = document.createElement(tag)
    for (const key of ['j', 'd', 'm', 'n', '/', 'Tab', 'Enter', '?']) {
      expect(keyAction(press(key, field), 'board')).toBeNull()
    }
  })

  test('keys typed in a contenteditable element are not board keys', () => {
    const box = document.createElement('div')
    box.setAttribute('contenteditable', 'true')
    const inner = document.createElement('span')
    box.appendChild(inner)
    expect(keyAction(press('d', inner), 'board')).toBeNull()
  })

  test('Escape in a field is back (the page blurs the field)', () => {
    expect(keyAction(press('Escape', document.createElement('textarea')), 'detail')).toBe('back')
  })

  test('Ctrl, Cmd and Alt combinations are left to the browser', () => {
    expect(keyAction(press('r', panelBox(), { ctrlKey: true }), 'board')).toBeNull()
    expect(keyAction(press('c', panelBox(), { metaKey: true }), 'board')).toBeNull()
    expect(keyAction(press('d', panelBox(), { altKey: true }), 'board')).toBeNull()
  })

  test('Enter on a button presses the button', () => {
    expect(keyAction(press('Enter', document.createElement('button')), 'board')).toBeNull()
  })

  test("the sidebar's own keys are the sidebar's", () => {
    for (const key of ['j', 'k', 'ArrowDown', 'ArrowUp', 'Enter']) {
      expect(keyAction(press(key), 'sidebar')).toBeNull()
    }
    expect(keyAction(press('d'), 'sidebar')).toBe('delete')
    expect(keyAction(press('m'), 'sidebar')).toBe('moveNext')
  })

  test('ticket keys work from the detail panel; Enter on its container goes in', () => {
    expect(keyAction(press('e'), 'detail')).toBe('edit')
    expect(keyAction(press('Enter'), 'detail')).toBe('open')
  })

  test('Enter from the page itself does nothing', () => {
    expect(keyAction(press('Enter', document.body), 'board')).toBeNull()
  })

  test('other keys do nothing', () => {
    expect(keyAction(press('x'), 'board')).toBeNull()
    expect(keyAction(press('Shift'), 'board')).toBeNull()
  })
})

describe('nextStatus / prevStatus', () => {
  test('follow the board order and stop at the ends', () => {
    expect(nextStatus('backlog')).toBe('todo')
    expect(nextStatus('review')).toBe('done')
    expect(nextStatus('done')).toBe('done')
    expect(prevStatus('todo')).toBe('backlog')
    expect(prevStatus('done')).toBe('review')
    expect(prevStatus('backlog')).toBe('backlog')
  })
})

describe('KEY_HELP', () => {
  test('lists every key in the map', () => {
    const listed = KEY_HELP.map(k => k.keys).join(' ')
    for (const key of ['j', 'k', 'tab', 'enter', 'esc', 'n', 'e', 'a', 'm', 'M', 'd', 's', 'S', 'c', 'r', '/', 'z', '?']) {
      expect(listed).toContain(key)
    }
  })
})
