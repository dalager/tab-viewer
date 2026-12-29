// @vitest-environment jsdom
// Issue #7 guard: load() owes its caller the same failure whether or not a book
// is already open. With a book open, the isOpen guard used to parse the URL with
// an unguarded new URL() and threw a TypeError synchronously out of load(), so
// the loading and error states were skipped and the rejection escaped into the
// caller; the identical input with no book open reached fetchSongbook, which
// reports '"..." is not a valid URL'. These tests drive the hook through load()
// only, so they hold whatever the caller submits.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSongbooks, type UseSongbooks } from '@/hooks/useSongbooks'

const ORIGIN = 'https://tabs.example'
const BOOK = `${ORIGIN}/books/demo/songbook.json`
/** Any requested URL resolves to this manifest, so the startup load is one book. */
const MANIFEST = { songbook: 1, name: 'Demo book', songs: [{ url: 'tabs/air.gp5', title: 'Air' }] }
const BAD_URL = 'http://'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  localStorage.clear()
  const bytes = new TextEncoder().encode(JSON.stringify(MANIFEST))
  fetchMock.mockImplementation(async () => new Response(bytes as Uint8Array<ArrayBuffer>))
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

describe('useSongbooks.load with a malformed URL', () => {
  it('fails the documented way when a book is already open: resolves null, status error, message names the URL', async () => {
    const { result } = renderHook(() => useSongbooks(BOOK))
    await untilReady(result)
    expect(result.current.status).toBe('ready')
    expect(result.current.active?.url).toBe(BOOK)

    const outcome = await act(async () => result.current.load(BAD_URL))

    expect(outcome).toBe(null)
    expect(result.current.status).toBe('error')
    expect(result.current.error).toBe(`Could not load songbook: "${BAD_URL}" is not a valid URL`)
  })

  it('fails the same way when no book is open, so the outcome does not depend on unrelated state', async () => {
    const { result } = renderHook(() => useSongbooks(BOOK))
    await untilReady(result)
    act(() => {
      result.current.unload()
    })

    const outcome = await act(async () => result.current.load(BAD_URL))

    expect(outcome).toBe(null)
    expect(result.current.status).toBe('error')
    expect(result.current.error).toBe(`Could not load songbook: "${BAD_URL}" is not a valid URL`)
  })

  it('still answers with the open book for its own URL, without fetching again', async () => {
    const { result } = renderHook(() => useSongbooks(BOOK))
    await untilReady(result)
    const callsAfterLoad = fetchMock.mock.calls.length
    expect(callsAfterLoad).toBeGreaterThan(0)

    const outcome = await act(async () => result.current.load(BOOK))

    expect(outcome).toBe(result.current.active)
    expect(fetchMock.mock.calls.length).toBe(callsAfterLoad)
  })
})