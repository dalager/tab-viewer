// @vitest-environment jsdom
// Issue #51 guard: when piece B is selected while piece A is still rendering,
// alphaTab's late events for the superseded piece A must not touch the load
// state of the piece being fetched now: isLoading only ends with the newest
// piece's own renderFinished or error. An error's notification still stands,
// though — a playback-asset failure silences every piece, stale or not.

import * as alphaTab from '@coderline/alphatab'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlphaTab } from '@/hooks/useAlphaTab'

/** The renderFinished and error handlers the mounted hook subscribed, so a test can fire them. */
const instanceEvents = vi.hoisted(() => ({
  renderFinished: [] as Array<() => void>,
  error: [] as Array<(e: unknown) => void>,
}))
/** The bytes the hook handed to alphaTab.load, to tell which piece reached the engine. */
const loads = vi.hoisted(() => ({ calls: [] as ArrayBuffer[] }))

vi.mock('@coderline/alphatab', async (importOriginal) => {
  const event = () => ({ on: () => {}, off: () => {} })
  class AlphaTabApi {
    scoreLoaded = event()
    // The events under test: keep their handlers so a test can fire them.
    renderFinished = {
      on: (fn: () => void) => instanceEvents.renderFinished.push(fn),
      off: (fn: () => void) => {
        const at = instanceEvents.renderFinished.indexOf(fn)
        if (at >= 0) instanceEvents.renderFinished.splice(at, 1)
      },
    }
    postRenderFinished = event()
    error = {
      on: (fn: (e: unknown) => void) => instanceEvents.error.push(fn),
      off: (fn: (e: unknown) => void) => {
        const at = instanceEvents.error.indexOf(fn)
        if (at >= 0) instanceEvents.error.splice(at, 1)
      },
    }
    playerReady = event()
    playerStateChanged = event()
    playerPositionChanged = event()
    playedBeatChanged = event()
    beatMouseDown = event()
    playbackRangeChanged = event()
    settings = { importer: {} }
    load(data: ArrayBuffer) {
      loads.calls.push(data)
    }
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

const URL_A = 'http://example.test/piece-a.gp5'
const URL_B = 'http://example.test/piece-b.gp5'

/** Answers piece A's fetch at once; piece B's fetch stays pending until the test releases it. */
let releaseB: () => void = () => {}

beforeEach(() => {
  instanceEvents.renderFinished.length = 0
  instanceEvents.error.length = 0
  loads.calls.length = 0
  const held = new Promise<Response>((resolve) => {
    releaseB = () => resolve(new Response(new Uint8Array([4, 5, 6])))
  })
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url === URL_B ? held : Promise.resolve(new Response(new Uint8Array([1, 2, 3]))),
    ),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
})

/** Fires the events at the mounted hook, the way alphaTab does. */
function emitRenderFinished(): void {
  act(() => {
    for (const fn of [...instanceEvents.renderFinished]) fn()
  })
}

function emitError(payload: unknown): void {
  act(() => {
    for (const fn of [...instanceEvents.error]) fn(payload)
  })
}

describe('the load in flight while a stale render lands (#51)', () => {
  it('keeps isLoading true when the superseded piece renders during the next fetch', async () => {
    const { result } = mountViewer()

    // Piece A loads and renders normally.
    await act(async () => {
      await result.current.loadFile(URL_A)
    })
    expect(result.current.isLoading).toBe(true)
    emitRenderFinished()
    expect(result.current.isLoading).toBe(false)

    // Piece B is selected while A's render pipeline is still alive; B's fetch
    // is held, so its bytes have not reached alphaTab yet.
    let pendingB: Promise<void> | null = null
    await act(async () => {
      pendingB = result.current.loadFile(URL_B)
    })
    expect(result.current.isLoading).toBe(true)
    expect(loads.calls).toHaveLength(1)

    // A's late renderFinished must not end B's loading.
    emitRenderFinished()
    expect(result.current.isLoading).toBe(true)

    // B's bytes arrive and reach alphaTab; only B's own render ends the loading.
    await act(async () => {
      releaseB()
      await pendingB
    })
    expect(loads.calls).toHaveLength(2)
    expect(result.current.isLoading).toBe(true)
    emitRenderFinished()
    expect(result.current.isLoading).toBe(false)
  })

  it('keeps the notification for a render error of the superseded piece, but not its loading', async () => {
    const { result } = mountViewer()

    await act(async () => {
      await result.current.loadFile(URL_A)
    })
    emitRenderFinished()

    let pendingB: Promise<void> | null = null
    await act(async () => {
      pendingB = result.current.loadFile(URL_B)
    })

    // A's pipeline fails late: the error still explains itself, but it says
    // nothing about B, whose fetch is pending, so B keeps loading.
    emitError(new Error('stale render of piece A'))
    expect(result.current.isLoading).toBe(true)
    expect(result.current.error).toBe('Could not render this piece: stale render of piece A')

    await act(async () => {
      releaseB()
      await pendingB
    })
    emitRenderFinished()
    expect(result.current.isLoading).toBe(false)
  })

  it('still surfaces a playback-asset failure during the next fetch', async () => {
    const { result } = mountViewer()

    await act(async () => {
      await result.current.loadFile(URL_A)
    })
    emitRenderFinished()

    let pendingB: Promise<void> | null = null
    await act(async () => {
      pendingB = result.current.loadFile(URL_B)
    })

    // The soundfont download fails while B's fetch is pending: the playback
    // notification must still reach the user, and B must still be loading.
    emitError(new alphaTab.FileLoadError('soundfont download failed', new XMLHttpRequest()))
    expect(result.current.error).toBe('Could not load a playback file: soundfont download failed')
    expect(result.current.isLoading).toBe(true)

    await act(async () => {
      releaseB()
      await pendingB
    })
    emitRenderFinished()
    expect(result.current.isLoading).toBe(false)
  })
})