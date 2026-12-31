// @vitest-environment jsdom
// Issue #47 guard: reopening the active book after another load failed must
// not keep the stale error on screen. load() of the already-open book takes
// the isOpen early return, which resolves with the book — a success outcome —
// so, per the interface docs ("Last failure message, cleared by the next
// successful load"), status must be 'ready' and error null, matching run()'s
// success path. These tests drive the hook through load() only.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSongbooks, type UseSongbooks } from '@/hooks/useSongbooks'

const ORIGIN = 'https://tabs.example'
/** A: the book that loads and stays open. */
const A_URL = `${ORIGIN}/books/a/songbook.json`
/** B: the book whose load fails while A stays open. */
const B_URL = `${ORIGIN}/books/b/songbook.json`
const MANIFEST = { songbook: 1, name: 'Book A', songs: [{ url: 'tabs/air.gp5', title: 'Air' }] }

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  localStorage.clear()
  const bytes = new TextEncoder().encode(JSON.stringify(MANIFEST))
  fetchMock.mockImplementation(async (input) => {
    if (String(input) === A_URL) return new Response(bytes as Uint8Array<ArrayBuffer>)
    // Offline: fetch rejects with an opaque TypeError, like a real network failure.
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

type Result = { current: UseSongbooks }

/** Let the startup effect's fetch of the linked book settle. */
async function untilReady(result: Result): Promise<void> {
  const deadline = Date.now() + 2000
  while (result.current.status === 'loading') {
    if (Date.now() > deadline) throw new Error('the startup book never loaded')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
  }
}

describe('reopening the open book after another load failed (#47)', () => {
  it('reports ready and clears the error when the already-open book is loaded again', async () => {
    const { result } = renderHook(() => useSongbooks(A_URL))
    await untilReady(result)
    expect(result.current.status).toBe('ready')
    expect(result.current.active?.url).toBe(A_URL)

    // A load of another book fails; A stays open and the failure is recorded.
    const outcomeB = await act(async () => result.current.load(B_URL))
    expect(outcomeB).toBe(null)
    expect(result.current.status).toBe('error')
    expect(result.current.error).not.toBe(null)
    expect(result.current.active?.url).toBe(A_URL)

    // The user reopens A (re-typed URL or remembered row): it resolves with
    // the open book without fetching again — a successful load.
    const callsBefore = fetchMock.mock.calls.length
    const outcomeA = await act(async () => result.current.load(A_URL))
    expect(outcomeA).toBe(result.current.active)
    expect(fetchMock.mock.calls.length).toBe(callsBefore)

    // The stale failure from B must not survive this success.
    expect(result.current.status).toBe('ready')
    expect(result.current.error).toBe(null)
  })
})