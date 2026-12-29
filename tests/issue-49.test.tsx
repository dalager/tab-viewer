// @vitest-environment jsdom
// Issue 49 guard: the Tracks trigger's tooltip advertised "(t)" as its key
// hint, the way every ToolButton does, but no shortcut opens the picker -
// the app binds 't' to toggling between all tracks and first-track-only.
// The trigger must describe the selection without advertising a key whose
// press does not perform the control's action.

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TrackPicker } from '@/components/TrackPicker'
import { SHORTCUTS } from '@/shortcuts'
import type { ScoreTrack } from '@/score/tracks'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

const TRACKS: ScoreTrack[] = [
  { index: 0, name: 'Lead', summary: 'program 25' },
  { index: 1, name: 'Bass', summary: 'program 34' },
]

/** Renders the picker and hands back its trigger, found as the e2e tests find it. */
function renderTrigger() {
  const { getByRole } = render(
    <TrackPicker
      tracks={TRACKS}
      selected={new Set()}
      onChange={() => {}}
      muted={new Set()}
      onToggleMute={() => {}}
    />,
  )
  return getByRole('button', { name: /^Tracks:/ })
}

describe('TrackPicker trigger', () => {
  it('advertises no key: the app binds t to the track toggle, not to opening the picker', () => {
    const title = renderTrigger().getAttribute('title') ?? ''

    // The tooltip still says what the button shows, as the accessible name does.
    expect(title).toBe('Tracks: All 2 tracks')
    // No "(key)" hint at all: nothing in the app opens this picker by key.
    expect(SHORTCUTS.find((shortcut) => shortcut.keys.includes('t'))?.action).toBe('toggleTracks')
    expect(title).not.toMatch(/\([^)]*\)\s*$/)
  })
})