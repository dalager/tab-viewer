// @vitest-environment jsdom
// Issue #20 guard: a shared link without ?book= resolves against whichever
// songbook is loaded, so on a fresh load of /p/alpha?bar=7 the address
// already names the open piece. The address bar must leave it alone — no
// ?book= appended, ?bar=7 kept — and must not grow history; the link's bar
// still applies. The identical link WITH ?book= (what the app itself writes)
// was already left untouched and stays so.

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { parseLocation } from '@/lib/permalink'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})

const BOOK = 'https://tabs.example/books/demo/songbook.json'

/** One songbook holding just alpha, the piece the shared link names. */
const TABS: TabEntry[] = [
  { id: 'alpha', book: BOOK, title: 'Alpha', artist: 'someone', ext: 'gp', file: `${BOOK}/alpha.gp` },
]

/** Puts the browser on the address the app would start from. */
function startAt(address: string): void {
  window.history.replaceState(null, '', address)
}

/** Mounts the hook wired the way App wires it, with alpha rendered once. */
function openOnLink(seeks: number[]) {
  return renderHook(() =>
    usePieceSelection({
      startLink: parseLocation(),
      tabs: TABS,
      bookUrl: BOOK,
      settled: true,
      loadBook: async () => null,
      renderVersion: 1,
      seekToBar: (index) => {
        seeks.push(index)
      },
    }),
  )
}

describe('the address bar on a fresh load (#20)', () => {
  it('leaves a book-less link with its bar alone and does not grow history', () => {
    startAt('/p/alpha?bar=7')
    const seeks: number[] = []
    const before = window.history.length

    const { result } = openOnLink(seeks)

    // The link names the open piece: the address keeps it as it came.
    expect(result.current.selected?.id).toBe('alpha')
    expect(window.location.pathname).toBe('/p/alpha')
    expect(window.location.search).toBe('?bar=7')
    // No phantom entry: Back returns to wherever the link was shared from.
    expect(window.history.length).toBe(before)
    // The bar the link asked for still applies, once.
    expect(seeks).toEqual([6])
  })

  it('leaves the same link with ?book= alone, as it always did', () => {
    startAt(`/p/alpha?book=${BOOK}`)
    const seeks: number[] = []
    const before = window.history.length

    const { result } = openOnLink(seeks)

    expect(result.current.selected?.id).toBe('alpha')
    expect(window.location.pathname).toBe('/p/alpha')
    expect(window.location.search).toBe(`?book=${BOOK}`)
    expect(window.history.length).toBe(before)
    expect(seeks).toEqual([])
  })
})