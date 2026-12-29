// @vitest-environment jsdom
// Issue #26: Space is the activation key of a focused button or checkbox-like
// control, so the app's shortcuts must not claim it from one — a matched
// shortcut is preventDefault()ed, which cancels the control's own activation.
// What the matcher owes its caller: a Space press aimed at such a control runs
// no action and prevents nothing, while the very same press aimed at anything
// else still runs play/pause, and the control's other keys still work.

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { matchShortcut, useHotkeys } from '@/hooks/useHotkeys'
import type { Shortcut } from '@/hooks/useHotkeys'
import { SHORTCUTS } from '@/shortcuts'
import type { ShortcutAction } from '@/shortcuts'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

/** What the browser sends when `key` goes down while `target` holds focus. */
function press(key: string, target: EventTarget): string | undefined {
  const event = { key, target, ctrlKey: false, metaKey: false, altKey: false }
  return matchShortcut(SHORTCUTS, event, false)?.action
}

/** An element as the browser would have built it, with the given attributes. */
function element(tag: string, attrs: Record<string, string> = {}): HTMLElement {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  document.body.append(node)
  return node
}

/** The controls whose own activation key is Space, and how the app builds them. */
const SPACE_CONTROLS: ReadonlyArray<[string, () => HTMLElement]> = [
  ['a toolbar or mute button', () => element('button')],
  ['the Radix track checkbox', () => element('button', { role: 'checkbox' })],
  ['a checkbox-role widget', () => element('div', { role: 'checkbox' })],
  ['a switch-role widget', () => element('div', { role: 'switch' })],
  ['a menuitemcheckbox-role widget', () => element('div', { role: 'menuitemcheckbox' })],
]

describe('the matcher with a Space-activated control focused (#26)', () => {
  it.each(SPACE_CONTROLS)('leaves Space to %s, whose activation key it is', (_what, make) => {
    expect(press(' ', make())).toBeUndefined()
  })

  it('still claims Space wherever no control owns it', () => {
    expect(press(' ', document.body)).toBe('playPause')
    expect(press(' ', element('div'))).toBe('playPause')
  })

  it('claims the control’s other keys as always', () => {
    const button = element('button')
    expect(press('j', button)).toBe('halfPageDown')
    expect(press('PageDown', button)).toBe('pageDown')
    // Enter has no binding, so it is left to the control natively.
    expect(press('Enter', button)).toBeUndefined()
  })

  it('keeps claiming Space on a playback slider, and holding it back in a field', () => {
    expect(press(' ', element('input', { type: 'range' }))).toBe('playPause')
    expect(press(' ', element('input', { type: 'text' }))).toBeUndefined()
    expect(press(' ', element('textarea'))).toBeUndefined()
  })
})

describe('the window listener with a control focused (#26)', () => {
  /** The app's real bindings for one action, narrowed to what the test needs. */
  const bindingsFor = <A extends ShortcutAction>(action: A): readonly Shortcut<A>[] =>
    SHORTCUTS.filter((shortcut): shortcut is Shortcut<A> => shortcut.action === action)

  /** A press on the focused control, delivered the way the browser delivers it. */
  function deliverTo(target: HTMLElement, key: string): KeyboardEvent {
    target.focus()
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }

  it('does not run play/pause, or prevent the press, for Space on a focused button', () => {
    const playPause = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('playPause'), { playPause }, false))

    const event = deliverTo(element('button'), ' ')

    expect(playPause).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('does not run play/pause, or prevent the press, for Space on a focused track checkbox', () => {
    const playPause = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('playPause'), { playPause }, false))

    const event = deliverTo(element('button', { role: 'checkbox' }), ' ')

    expect(playPause).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('still runs play/pause, and stops the page scrolling, for Space aimed at nothing', () => {
    const playPause = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('playPause'), { playPause }, false))

    const event = deliverTo(document.body, ' ')

    expect(playPause).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
  })

  it('still runs the control’s other shortcuts, with preventDefault', () => {
    const halfPageDown = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('halfPageDown'), { halfPageDown }, false))

    const event = deliverTo(element('button'), 'j')

    expect(halfPageDown).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
  })
})