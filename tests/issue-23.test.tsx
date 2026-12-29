// @vitest-environment jsdom
// Issue #23: every tab persists favorites to the one shared localStorage key.
// A tab whose state loaded before another tab starred a piece must take that
// change in, or its persistence effect serializes its stale set over the
// shared one and silently deletes the other tab's star. What the hook owes
// its caller: after both tabs have starred, storage holds both stars.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useFavorites } from '@/hooks/useFavorites'
import { pieceKey } from '@/lib/pieces'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})

const STORAGE_KEY = 'tab-viewer:favorites'
const BOOK = 'https://tabs.example/demo.sbk'
const X = { book: BOOK, id: 'piece-x' }
const Y = { book: BOOK, id: 'piece-y' }
const KEY_X = pieceKey(X)
const KEY_Y = pieceKey(Y)

/** What the shared storage holds, as any other tab would read it. */
function stored(): string[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? (JSON.parse(raw) as string[]) : []
}

/** A browser delivers another tab's write to this window as a storage event. */
function deliverOtherTabWrite(): void {
  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: STORAGE_KEY,
        newValue: localStorage.getItem(STORAGE_KEY),
        oldValue: JSON.stringify([]),
        url: window.location.href,
        storageArea: localStorage,
      }),
    )
  })
}

describe('useFavorites across tabs (#23)', () => {
  it('keeps the other tab\'s star when this tab stars a piece', () => {
    // Tab B opens first and loads its state while storage is still empty;
    // tab A opens afterwards, so B works from a set that knows nothing yet.
    const tabB = renderHook(() => useFavorites(BOOK))
    const tabA = renderHook(() => useFavorites(BOOK))

    act(() => {
      tabA.result.current.toggleFavorite(X)
    })
    expect(stored()).toContain(KEY_X)
    expect(tabB.result.current.isFavorite(X)).toBe(false)

    // The browser hands A's change to the other tab: B resyncs to it…
    deliverOtherTabWrite()
    expect(tabB.result.current.isFavorite(X)).toBe(true)

    // …so B starring a piece of its own lands on top of A's star, and the
    // persisted set keeps both.
    act(() => {
      tabB.result.current.toggleFavorite(Y)
    })

    expect(stored()).toContain(KEY_X)
    expect(stored()).toContain(KEY_Y)
  })
})