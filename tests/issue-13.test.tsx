// @vitest-environment jsdom
// Issue #13 guard: taking a collection off the list must be permanent even when
// an add of it is still fetching. When the in-flight fetch completes, the remove
// that landed while it was in flight has the last word: the collection stays out
// of state and localStorage, and the add reports it saved nothing. A remove from
// before the add started does not count, so adding again still works.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCollections } from '@/hooks/useCollections'
import { COLLECTIONS_KEY } from '@/lib/savedCollections'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const INPUT = 'https://songs.example/collection.json'
// What a successful fetch hands back: a valid collection document.
const BODY = JSON.stringify({ collection: 1, name: 'Fetched name', books: [] })

/** What the storage holds, as any other tab would read it. */
function stored(): { url: string }[] {
  const raw = localStorage.getItem(COLLECTIONS_KEY)
  return raw ? (JSON.parse(raw) as { url: string }[]) : []
}

describe('useCollections removal during an add (#13)', () => {
  it('keeps the collection removed when the in-flight add completes', async () => {
    localStorage.setItem(COLLECTIONS_KEY, JSON.stringify([{ url: INPUT, name: 'Already saved' }]))

    // Nothing resolves until the test releases the fetch, so the remove below
    // lands squarely inside the in-flight window.
    let release!: (response: { ok: boolean; text: () => Promise<string> }) => void
    vi.stubGlobal('fetch', () => new Promise((resolve) => { release = resolve }))

    const { result } = renderHook(() => useCollections(null))

    // 1) The user submits add(X): the fetch starts, adding becomes true.
    let added: Promise<boolean> | undefined
    act(() => {
      added = result.current.add(INPUT)
    })
    expect(result.current.adding).toBe(true)

    // 2) While the fetch is in flight the user clicks Remove on X.
    act(() => {
      result.current.remove(INPUT)
    })
    expect(result.current.saved.some((c) => c.url === INPUT)).toBe(false)

    // 3) The fetch succeeds.
    let resolved: boolean | undefined
    await act(async () => {
      release({ ok: true, text: () => Promise.resolve(BODY) })
      resolved = await added
      // Let the persist effect and the rest of the chain land.
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    // The remove has the last word: X stays off the list and out of storage…
    expect(result.current.saved.some((c) => c.url === INPUT)).toBe(false)
    expect(stored().some((c) => c.url === INPUT)).toBe(false)
    // …and the add tells its caller nothing was saved, so the form keeps the input.
    expect(resolved).toBe(false)
  })

  it('still adds a collection whose remove happened before the add started', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, text: () => Promise.resolve(BODY) }),
    )

    const { result } = renderHook(() => useCollections(null))

    let first: boolean | undefined
    await act(async () => {
      first = await result.current.add(INPUT)
    })
    expect(first).toBe(true)
    expect(result.current.saved.map((c) => c.url)).toContain(INPUT)

    act(() => {
      result.current.remove(INPUT)
    })

    let second: boolean | undefined
    await act(async () => {
      second = await result.current.add(INPUT)
    })
    expect(second).toBe(true)
    expect(result.current.saved.map((c) => c.url)).toContain(INPUT)
  })
})