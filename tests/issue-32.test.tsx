// @vitest-environment jsdom
// Issue #32 guard: a key pressed twice before React re-renders must still act
// twice. useHotkeys refreshes its action ref only in a passive effect after a
// commit, so two auto-repeat keydowns in one burst both run this render's
// callbacks. The metronome toggle, the zoom step and the layout cycle must
// each apply their own step, not re-apply the one captured at render.

import { useRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type * as alphaTab from '@coderline/alphatab'
import { useHotkeys } from '@/hooks/useHotkeys'
import { usePlayerSettings } from '@/hooks/usePlayerSettings'
import { useScoreDisplay } from '@/hooks/useScoreDisplay'
import { SHORTCUTS, type ShortcutActions } from '@/shortcuts'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

/** Every shortcut action as a no-op; a view names the ones it presses. */
function inertActions(): ShortcutActions {
  const actions = {} as ShortcutActions
  for (const shortcut of SHORTCUTS) actions[shortcut.action] = () => {}
  return actions
}

/** One key press, committed before the next one, like a normal press. */
function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

/**
 * Two presses with no React commit in between, like OS auto-repeat while the
 * main thread is busy: useHotkeys' latest ref still holds this render's
 * actions, so both invocations run the same closure.
 */
function pressTwice(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

/** The metronome control, wired as App.tsx wires it. */
function MetronomeView({ api }: { api: alphaTab.AlphaTabApi | null }) {
  const score = usePlayerSettings(api)
  useHotkeys(SHORTCUTS, { ...inertActions(), toggleMetronome: score.toggleMetronome }, false)
  return <span data-testid="metronome">{score.metronome ? 'on' : 'off'}</span>
}

/** The score view, wired as App.tsx wires it: zoom steps of 0.1. */
function ScoreView() {
  const viewportRef = useRef<HTMLDivElement>(null)
  // A null api: the display settings under test do not need alphaTab.
  const display = useScoreDisplay(null, null, 0, viewportRef)
  useHotkeys(
    SHORTCUTS,
    {
      ...inertActions(),
      zoomIn: () => display.zoomBy(0.1),
      zoomOut: () => display.zoomBy(-0.1),
      resetZoom: display.resetZoom,
      cycleLayout: display.cycleLayout,
    },
    false,
  )
  return (
    <div
      ref={viewportRef}
      data-testid="score"
      data-scale={display.scale}
      data-layout={display.layout}
    />
  )
}

/** A player stand-in that records every metronomeVolume write. */
function fakePlayer(): { api: alphaTab.AlphaTabApi; writes: number[] } {
  const writes: number[] = []
  const api = {
    scoreLoaded: { on: () => {}, off: () => {} },
    set metronomeVolume(volume: number) {
      writes.push(volume)
    },
  } as unknown as alphaTab.AlphaTabApi
  return { api, writes }
}

describe('rapid presses inside one React batch (#32)', () => {
  it('two quick m presses toggle the metronome twice and leave it off', () => {
    const { api, writes } = fakePlayer()
    const { getByTestId } = render(<MetronomeView api={api} />)
    const state = () => getByTestId('metronome').textContent

    // Sanity: isolated presses toggle on and off, one volume write each.
    press('m')
    expect(state()).toBe('on')
    expect(writes).toEqual([1])
    press('m')
    expect(state()).toBe('off')
    expect(writes).toEqual([1, 0])

    // The burst: both keydowns run the same closure, yet each must toggle.
    writes.length = 0
    pressTwice('m')
    expect(state()).toBe('off')
    expect(writes).toEqual([1, 0])
  })

  it('two quick + presses zoom in by two steps', () => {
    const { getByTestId } = render(<ScoreView />)
    const scale = () => Number(getByTestId('score').getAttribute('data-scale'))

    // Sanity: one press advances one step.
    press('+')
    expect(scale()).toBe(1.1)

    // The burst: each press must advance from where the previous one landed.
    pressTwice('+')
    expect(scale()).toBe(1.3)
  })

  it('two quick l presses cycle the layout back to where the burst started', () => {
    const { getByTestId } = render(<ScoreView />)
    const layout = () => getByTestId('score').getAttribute('data-layout')

    // Sanity: one press advances page -> horizontal.
    press('l')
    expect(layout()).toBe('horizontal')

    // The burst: horizontal -> page -> horizontal, one step per press.
    pressTwice('l')
    expect(layout()).toBe('horizontal')
  })
})