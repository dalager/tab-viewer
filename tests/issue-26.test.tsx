// @vitest-environment jsdom
// Issue #26: Space activates a focused button, so the app's play/pause must not
// claim it from a button reached with Tab: a claimed key is preventDefault()ed,
// which cancels the button's own activation. A button that only kept the focus
// after a click is another matter: click a piece, press Space, and it plays.

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useHotkeys } from '@/hooks/useHotkeys'
import { SHORTCUTS, type ShortcutActions } from '@/shortcuts'

const playPause = vi.fn()
const halfPageDown = vi.fn()

/** The app's own shortcuts; only the two actions these tests press do anything. */
function shortcutActions(): ShortcutActions {
  const actions = {} as ShortcutActions
  for (const shortcut of SHORTCUTS) actions[shortcut.action] = () => {}
  return { ...actions, playPause, halfPageDown }
}

beforeEach(() => {
  vi.clearAllMocks()
  renderHook(() => useHotkeys(SHORTCUTS, shortcutActions(), false))
})

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

/** A control on the page, with the given attributes. */
function control(tag: string, attrs: Record<string, string> = {}): HTMLElement {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  document.body.append(node)
  return node
}

/** A key press on whatever has the focus, as the browser delivers it. */
function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  const target = document.activeElement ?? document.body
  target.dispatchEvent(event)
  return event
}

/** jsdom does not move the focus on Tab, so that part is done by hand. */
function tabTo(node: HTMLElement): void {
  press('Tab')
  node.focus()
}

function click(node: HTMLElement): void {
  node.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  node.focus()
  node.click()
}

describe('Space with a button focused (#26)', () => {
  it.each([
    ['a button', {}],
    ['a track checkbox, which is a button too', { role: 'checkbox' }],
  ])('is left to %s reached with Tab', (_what, attrs) => {
    tabTo(control('button', attrs))

    expect(press(' ').defaultPrevented).toBe(false)
    expect(playPause).not.toHaveBeenCalled()
  })

  it('plays after a click on a button, which keeps the focus', () => {
    click(control('button'))

    expect(press(' ').defaultPrevented).toBe(true)
    expect(playPause).toHaveBeenCalledOnce()
  })

  it('goes by how the focus moved last', () => {
    const first = control('button')
    const second = control('button')

    tabTo(first)
    click(second)
    press(' ')
    expect(playPause).toHaveBeenCalledOnce()

    tabTo(first)
    press(' ')
    expect(playPause).toHaveBeenCalledOnce()
  })

  it('plays after Tab when the focus is not on a button', () => {
    tabTo(control('input', { type: 'range' }))
    press(' ')
    expect(playPause).toHaveBeenCalledOnce()
  })

  it('takes no other shortcut away from a button reached with Tab', () => {
    tabTo(control('button'))

    expect(press('j').defaultPrevented).toBe(true)
    expect(halfPageDown).toHaveBeenCalledOnce()
  })
})
