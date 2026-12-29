// @vitest-environment jsdom
// Issue #25: SpeedControl's playback-speed slider is a native
// <input type="range">, which cannot be typed into. What the matcher owes its
// caller: a plain press aimed at that slider runs its action, the keys that
// move the slider natively stay with the slider, and the very same press
// inside a field that does take typing remains suppressed.

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { matchShortcut, useHotkeys } from '@/hooks/useHotkeys'
import type { Shortcut } from '@/hooks/useHotkeys'
import { SHORTCUTS } from '@/shortcuts'
import type { ShortcutAction } from '@/shortcuts'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

/** Each plain key and the action it must run, per the app's shortcut table. */
const PLAIN_KEYS: ReadonlyArray<[string, string]> = [
  [' ', 'playPause'],
  ['j', 'halfPageDown'],
  ['k', 'halfPageUp'],
  ['n', 'nextPiece'],
  ['p', 'previousPiece'],
  ['t', 'toggleTracks'],
]

/** Bound keys the HTML spec lets a focused range slider act on itself. */
const SLIDER_KEYS: ReadonlyArray<string> = ['PageUp', 'PageDown', 'Home', 'End']

/** What the browser sends when `key` goes down while `target` holds focus. */
function press(key: string, target: EventTarget): string | undefined {
  const event = { key, target, ctrlKey: false, metaKey: false, altKey: false }
  return matchShortcut(SHORTCUTS, event, false)?.action
}

/** An element of the given tag, as the browser would have built it. */
function element(tag: string, type?: string): HTMLElement {
  const node = document.createElement(tag)
  if (type) node.setAttribute('type', type)
  document.body.append(node)
  return node
}

describe('shortcuts with the playback-speed slider focused (#25)', () => {
  it.each(PLAIN_KEYS)('runs %s as %s while the slider holds focus', (key, action) => {
    expect(press(key, element('input', 'range'))).toBe(action)
  })

  it('frees plain keys whatever case the slider attribute was written in', () => {
    expect(press('j', element('input', 'RANGE'))).toBe('halfPageDown')
  })

  it.each(SLIDER_KEYS)('leaves %s to the slider it moves natively', (key) => {
    expect(press(key, element('input', 'range'))).toBeUndefined()
  })

  it('holds nothing back once focus leaves the slider', () => {
    const slider = element('input', 'range')
    slider.blur()

    expect(press(' ', document.body)).toBe('playPause')
  })

  it('keeps holding presses back inside fields that take typing', () => {
    expect(press(' ', element('input', 'text'))).toBeUndefined()
    expect(press(' ', element('textarea'))).toBeUndefined()
    expect(press('j', element('select'))).toBeUndefined()
  })
})

describe('the window listener with the slider focused (#25)', () => {
  /** The app's real bindings for one action, narrowed to what the test needs. */
  const bindingsFor = <A extends ShortcutAction>(action: A): readonly Shortcut<A>[] =>
    SHORTCUTS.filter((shortcut): shortcut is Shortcut<A> => shortcut.action === action)

  /** A press on a focused slider, delivered the way the browser delivers it. */
  function deliverTo(target: HTMLElement, key: string): KeyboardEvent {
    target.focus()
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }

  it('runs the action for a plain press on a slider, and stops the page scrolling', () => {
    const playPause = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('playPause'), { playPause }, false))

    const event = deliverTo(element('input', 'range'), ' ')

    expect(playPause).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not steal the keys that move the slider, so it keeps moving', () => {
    const pageDown = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('pageDown'), { pageDown }, false))

    const event = deliverTo(element('input', 'range'), 'PageDown')

    expect(pageDown).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a press made inside a text field to the field', () => {
    const playPause = vi.fn()
    renderHook(() => useHotkeys(bindingsFor('playPause'), { playPause }, false))

    const event = deliverTo(element('input', 'text'), ' ')

    expect(playPause).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})