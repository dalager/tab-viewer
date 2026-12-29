import { useEffect, useRef } from 'react'

export interface Shortcut<A extends string = string> {
  /** event.key values that trigger this shortcut. */
  keys: string[]
  /** Shown in the help overlay. */
  label: string
  description: string
  group: string
  /** Requires Ctrl/Cmd (the sole exception to the modifier guard). */
  withCtrl?: boolean
  /** Still fires while a dialog is open (Escape and ?). */
  allowInOverlay?: boolean
  /** Name of the action to run; the caller supplies the implementations. */
  action: A
}

/**
 * The keys a focused range slider acts on itself: the HTML spec lets arrows,
 * PageUp/PageDown, Home and End move its value, so a press on one of those
 * belongs to the slider rather than to the app's shortcuts.
 */
const SLIDER_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

function isTypingTarget(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  if (tag === 'input') {
    const input = target as HTMLInputElement
    // Not every input takes typed text: a slider cannot be typed into, so it
    // holds back only the keys that move it, and the rest belong to the app.
    return input.type === 'range' ? SLIDER_KEYS.has(key) : true
  }
  return tag === 'textarea' || tag === 'select' || target.isContentEditable
}

/**
 * The shortcut a key press triggers, or undefined when none applies: typing in
 * a field and holding Ctrl/Cmd/Alt suppress shortcuts that do not opt in.
 */
export function matchShortcut<A extends string>(
  shortcuts: readonly Shortcut<A>[],
  event: Pick<KeyboardEvent, 'key' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  overlayOpen: boolean,
): Shortcut<A> | undefined {
  const typing = isTypingTarget(event.target, event.key)
  const modified = event.ctrlKey || event.metaKey || event.altKey

  return shortcuts.find((shortcut) => {
    if (!shortcut.keys.includes(event.key)) return false
    if (shortcut.withCtrl && !(event.ctrlKey || event.metaKey)) return false
    if (!shortcut.withCtrl && modified) return false
    if (overlayOpen && !shortcut.allowInOverlay) return false
    // Only Escape leaves a field: ? works in overlays but must still type a ?.
    if (typing && !shortcut.withCtrl && event.key !== 'Escape') return false
    return true
  })
}

/**
 * One window keydown listener for the whole app.
 *
 * Suppressed inside text inputs and when Ctrl/Cmd/Alt is held, except for
 * shortcuts that explicitly opt in. Handled keys get preventDefault() so
 * PageDown does not also scroll natively.
 *
 * Space is left to a button reached with Tab, which it activates. A button that
 * merely kept the focus after a click does not get it: there Space still plays.
 */
export function useHotkeys<A extends string>(
  shortcuts: readonly Shortcut<A>[],
  actions: Record<A, () => void>,
  overlayOpen: boolean,
): void {
  // Read when a key is pressed, so the listener never has to be re-attached
  // just because an action closed over newer state.
  const latest = useRef({ actions, overlayOpen })
  useEffect(() => {
    latest.current = { actions, overlayOpen }
  })

  useEffect(() => {
    // Whether the focus was last moved by Tab rather than by a click or a tap.
    let tabbed = false
    const onPointerDown = () => {
      tabbed = false
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') tabbed = true
      if (event.key === ' ' && tabbed && event.target instanceof HTMLButtonElement) return

      const { actions, overlayOpen } = latest.current
      const shortcut = matchShortcut(shortcuts, event, overlayOpen)
      if (!shortcut) return

      event.preventDefault()
      actions[shortcut.action]()
    }

    window.addEventListener('keydown', onKeyDown)
    // Capturing, so that a handler that stops the event does not hide it.
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [shortcuts])
}
