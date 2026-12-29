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

/** ARIA roles the browser presses or toggles with Space, like a native button. */
const SPACE_ACTIVATED_ROLES = new Set([
  'button',
  'checkbox',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'switch',
])

/**
 * Whether Space is the activation key of the focused element: a <button>, or
 * an element wearing a role the browser presses or toggles with Space. The
 * app's shortcuts must not claim that key from such a control — claiming it
 * means preventDefault(), which cancels the control's own activation.
 */
function usesSpaceAsActivationKey(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.tagName.toLowerCase() === 'button') return true
  const role = target.getAttribute?.('role')
  return typeof role === 'string' && SPACE_ACTIVATED_ROLES.has(role)
}

/**
 * The shortcut a key press triggers, or undefined when none applies: typing in
 * a field and holding Ctrl/Cmd/Alt suppress shortcuts that do not opt in, and
 * Space on a focused button-like control belongs to that control.
 */
export function matchShortcut<A extends string>(
  shortcuts: readonly Shortcut<A>[],
  event: Pick<KeyboardEvent, 'key' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  overlayOpen: boolean,
): Shortcut<A> | undefined {
  const typing = isTypingTarget(event.target, event.key)
  const modified = event.ctrlKey || event.metaKey || event.altKey
  // Space is a focused button's or checkbox-like control's own activation
  // key: claiming it would preventDefault() the press and cancel the
  // control's activation, so no shortcut matches it there.
  if (event.key === ' ' && usesSpaceAsActivationKey(event.target)) return undefined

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
    const onKeyDown = (event: KeyboardEvent) => {
      const { actions, overlayOpen } = latest.current
      const shortcut = matchShortcut(shortcuts, event, overlayOpen)
      if (!shortcut) return

      event.preventDefault()
      actions[shortcut.action]()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcuts])
}
