// @vitest-environment jsdom
// Issue #50 guard: a failed download of a playback file — the soundfont, e.g.
// refused by a host's per-file size limit — must not be reported as "Could not
// render this piece", although alphaTab routes those failures through the same
// error event. A genuine render failure keeps that wording.

import * as alphaTab from '@coderline/alphatab'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlphaTab } from '@/hooks/useAlphaTab'

/** The error handlers the mounted hook subscribed, so a test can fire payloads. */
const errorHandlers = vi.hoisted(() => ({ fns: [] as Array<(e: unknown) => void> }))

vi.mock('@coderline/alphatab', async (importOriginal) => {
  const event = () => ({ on: () => {}, off: () => {} })
  class AlphaTabApi {
    scoreLoaded = event()
    renderFinished = event()
    postRenderFinished = event()
    // The event under test: keep its handlers so a test can fire payloads at them.
    error = {
      on: (fn: (e: unknown) => void) => errorHandlers.fns.push(fn),
      off: (fn: (e: unknown) => void) => {
        const at = errorHandlers.fns.indexOf(fn)
        if (at >= 0) errorHandlers.fns.splice(at, 1)
      },
    }
    playerReady = event()
    playerStateChanged = event()
    playerPositionChanged = event()
    playedBeatChanged = event()
    beatMouseDown = event()
    playbackRangeChanged = event()
    destroy() {}
  }
  return { ...(await importOriginal<object>()), AlphaTabApi }
})

/** The viewer, mounted the way App.tsx mounts it: a container and a viewport div. */
function mountViewer() {
  const containerRef = { current: document.createElement('div') }
  const viewportRef = { current: document.createElement('div') }
  return renderHook(() => useAlphaTab(containerRef, viewportRef))
}

/** Fires a payload at the error event, the way alphaTab does. */
function raiseError(payload: unknown): void {
  act(() => {
    for (const fn of [...errorHandlers.fns]) fn(payload)
  })
}

beforeEach(() => {
  errorHandlers.fns.length = 0
})

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

describe('playback file download failures (#50)', () => {
  it('does not blame rendering when a playback file cannot be downloaded', () => {
    const { result } = mountViewer()
    // What alphaTab raises when the soundfont request fails, e.g. behind a
    // host's per-file size limit.
    raiseError(new alphaTab.FileLoadError('host refused the file', new XMLHttpRequest()))

    expect(result.current.error).not.toBeNull()
    expect(result.current.error).not.toMatch(/^Could not render this piece/)
    expect(result.current.error).toMatch(/playback/i)
  })

  it('keeps the render wording for a genuine render failure', () => {
    const { result } = mountViewer()
    raiseError(new alphaTab.AlphaTabError(alphaTab.AlphaTabErrorType.General, 'broken staff'))

    expect(result.current.error).toBe('Could not render this piece: broken staff')
  })
})