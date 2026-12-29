// @vitest-environment jsdom
// What a freshly loaded piece owes the reader: it starts at the beginning
// with no cursor shown, and a seek the previous piece never confirmed must
// not make the new piece scroll anywhere (issue #43).

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTransport } from '@/hooks/useTransport'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// followSeek waits two animation frames before scrolling; run them without
// waiting for real frames.
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    setTimeout(() => callback(0), 0)
    return 0
  })
})

/** Wait long enough for the frames queued by followSeek to run. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

/** Minimal stand-in for alphaTab's event objects: on, off and emit. */
function emitter() {
  const handlers: Array<(args: unknown) => void> = []
  return {
    on: (handler: (args: unknown) => void) => handlers.push(handler),
    off: (handler: (args: unknown) => void) => {
      const at = handlers.indexOf(handler)
      if (at >= 0) handlers.splice(at, 1)
    },
    emit: (args: unknown) => {
      for (const handler of [...handlers]) handler(args)
    },
  }
}

type Api = NonNullable<Parameters<typeof useTransport>[0]>

/** The pieces: four bars on A, two on B, ticks straight off the bar start. */
const pieceA = [0, 480, 960, 1440].map((start, index) => ({ index, start }))
const pieceB = [0, 480].map((start, index) => ({ index, start }))

/** A stand-in for the AlphaTabApi instance useAlphaTab keeps for the session. */
function makeApi(bars: typeof pieceA) {
  return {
    scoreLoaded: emitter(),
    playerReady: emitter(),
    playerStateChanged: emitter(),
    playerPositionChanged: emitter(),
    playedBeatChanged: emitter(),
    beatMouseDown: emitter(),
    tickPosition: -1,
    tickCache: { getMasterBarStart: (bar: { start: number }) => bar.start },
    score: { masterBars: bars },
    scrollToCursor: vi.fn(),
    playPause: vi.fn(),
    stop: vi.fn(),
  }
}

describe('useTransport across pieces', () => {
  it('leaves no pending seek behind when a piece loads, so an unrelated seek does not scroll', async () => {
    const api = makeApi(pieceA)
    const { result } = renderHook(() => useTransport(api as unknown as Api))

    // Park the cursor on bar 3 of the first piece; its seek is never confirmed.
    act(() => {
      result.current.seekToBar(3)
    })
    expect(result.current.cursorVisible).toBe(true)
    expect(api.tickPosition).toBe(1440)

    // Switch to the next piece on the same instance: scoreLoaded fires.
    api.score = { masterBars: pieceB }
    act(() => {
      api.scoreLoaded.emit(undefined)
    })
    expect(result.current.cursorVisible).toBe(false)
    expect(result.current.currentBar()).toBe(null)

    // An unrelated isSeek event on the new piece (a click-seek, or the synth's
    // own load seeks): nothing is pending on B, so the view must not scroll.
    act(() => {
      api.playerPositionChanged.emit({ isSeek: true, currentTick: 2000 })
    })
    await settle()

    expect(api.scrollToCursor).not.toHaveBeenCalled()
  })

  it('still follows a seek the new piece confirms itself', async () => {
    const api = makeApi(pieceA)
    const { result } = renderHook(() => useTransport(api as unknown as Api))

    api.score = { masterBars: pieceB }
    act(() => {
      api.scoreLoaded.emit(undefined)
    })

    act(() => {
      result.current.seekToBar(1)
    })
    act(() => {
      api.playerPositionChanged.emit({ isSeek: true, currentTick: 480 })
    })
    await settle()

    expect(api.scrollToCursor).toHaveBeenCalledTimes(1)
  })
})