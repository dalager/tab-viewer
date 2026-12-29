// @vitest-environment jsdom
// Issue #10 guard: forgetting a book must keep it gone even while its load is
// still in flight. unload()/clearAll() discard an in-flight load by bumping
// loadToken, but forget() only did that when the book was already the active
// one, so Forget (the ✕ beside a remembered book, which has no
// disabled-while-loading guard) let a still-settling fetch re-open the book
// it had just dropped and put it back at the front of the remembered list,
// persisted as the next session's book. These tests drive the hook through
// load()/forget() with a gated fetch, the way the songbook dialog reaches them.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSongbooks, type UseSongbooks } from '@/hooks/useSongbooks'
import type { Songbook } from '@/lib/songbook'

const ORIGIN = 'https://tabs.example'
const ACTIVE_KEY = 'tab-viewer:songbook'
const REMEMBERED_KEY = 'tab-viewer:songbooks'
/** Y: the book left open last session, and remembered. */
const START_BOOK = `${ORIGIN}/books/y/songbook.json`
/** X: remembered; its load is the one still in flight when it gets forgotten. */
const GATED_BOOK = `${ORIGIN}/books/x/songbook.json`
/** Z: remembered and never loaded, for the unrelated-load test. */
const OTHER_BOOK = `${ORIGIN}/books/z/songbook.json`

const fetchMock = vi.fn<typeof fetch>()
/** Set once X's gated fetch is waiting; the test releases it to settle the load. */
let releaseGated: (() => void) | undefined

function responseFor(name: string): Response {
  const manifest = { songbook: 1, name, songs: [{ url: 'tabs/a.gp5', title: 'A' }] }
  const bytes = new TextEncoder().encode(JSON.stringify(manifest))
  return new Response(bytes as Uint8Array<ArrayBuffer>)
}

/** Seeds the session the way a previous one left it: `active` open, all remembered. */
function seedSession(active: string, ...remembered: Array<{ url: string; name: string }>): void {
  localStorage.setItem(ACTIVE_KEY, active)
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify(remembered))
}

type Result = { current: UseSongbooks }

/** Let the startup effect's fetch of the stored book settle. */
async function untilReady(result: Result): Promise<void> {
  const deadline = Date.now() + 2000
  while (result.current.status === 'loading') {
    if (Date.now() > deadline) throw new Error('the startup book never loaded')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
}

beforeEach(() => {
  localStorage.clear()
  releaseGated = undefined
  fetchMock.mockImplementation(async (input) => {
    // X's fetch stays pending until the test releases it; everything else,
    // including the startup load of Y, answers straight away.
    if (String(input) === GATED_BOOK) {
      return new Promise<Response>((resolve) => {
        releaseGated = () => resolve(responseFor('Book X'))
      })
    }
    return responseFor('Book Y')
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('forgetting a book whose load is still in flight (#10)', () => {
  it('keeps the forgotten book gone instead of letting its settling load resurrect it', async () => {
    seedSession(START_BOOK, { url: START_BOOK, name: 'Y' }, { url: GATED_BOOK, name: 'X' })
    const { result } = renderHook(() => useSongbooks(null))
    await untilReady(result)
    expect(result.current.active?.url).toBe(START_BOOK)
    expect(result.current.remembered.map((b) => b.url)).toContain(GATED_BOOK)

    // Start loading X; the fetch is now in flight and gated.
    let pending: Promise<Songbook | null> | undefined
    await act(async () => {
      pending = result.current.load(GATED_BOOK)
    })
    expect(result.current.status).toBe('loading')

    // Before the fetch settles, the user clicks Forget on X in the remembered
    // list. Y is the active book, so this is not the unload() path.
    await act(async () => {
      result.current.forget(GATED_BOOK)
    })
    expect(result.current.remembered.map((b) => b.url)).not.toContain(GATED_BOOK)

    // Let X's fetch settle, superseded or not.
    let outcome: Songbook | null | undefined
    await act(async () => {
      releaseGated?.()
      outcome = await pending
      await new Promise((resolve) => setTimeout(resolve, 5))
    })

    // X stayed gone on every count forget promises: the discarded load
    // resolved to null, Y remains the active book, X is not back in the
    // remembered list, and nothing is stuck on loading.
    expect(outcome).toBe(null)
    expect(result.current.active?.url).toBe(START_BOOK)
    expect(result.current.status).toBe('ready')
    expect(result.current.error).toBe(null)
    expect(result.current.remembered.map((b) => b.url)).toEqual([START_BOOK])
    // Nor is the forgotten book persisted as the next session's book.
    expect(localStorage.getItem(ACTIVE_KEY)).toBe(START_BOOK)
    const stored = JSON.parse(localStorage.getItem(REMEMBERED_KEY) ?? '[]') as Array<{ url: string }>
    expect(stored.map((b) => b.url)).not.toContain(GATED_BOOK)
  })

  it('does not cancel a load in flight for some other book', async () => {
    seedSession(
      START_BOOK,
      { url: START_BOOK, name: 'Y' },
      { url: GATED_BOOK, name: 'X' },
      { url: OTHER_BOOK, name: 'Z' },
    )
    const { result } = renderHook(() => useSongbooks(null))
    await untilReady(result)

    // X's load is in flight and gated; the user forgets Z instead, which is
    // neither the active book nor the one being fetched.
    let pending: Promise<Songbook | null> | undefined
    await act(async () => {
      pending = result.current.load(GATED_BOOK)
    })
    await act(async () => {
      result.current.forget(OTHER_BOOK)
    })
    expect(result.current.status).toBe('loading')

    // X's load still commits: it was not the one forgotten.
    await act(async () => {
      releaseGated?.()
      await pending
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    expect(result.current.active?.url).toBe(GATED_BOOK)
    expect(result.current.status).toBe('ready')
    const urls = result.current.remembered.map((b) => b.url)
    expect(urls).toContain(GATED_BOOK)
    expect(urls).toContain(START_BOOK)
    expect(urls).not.toContain(OTHER_BOOK)
  })
})