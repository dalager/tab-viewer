// @vitest-environment jsdom
// Issue #20: a link without ?book= opens its piece in the loaded songbook. The
// address then gains that book, so that a copy of it opens the same piece
// anywhere, but in place: the bar the link asked for stays, and Back does not
// have to pass the same piece twice.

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
const TABS: TabEntry[] = [
  { id: 'alpha', book: BOOK, title: 'Alpha', artist: 'someone', ext: 'gp', file: `${BOOK}/alpha.gp` },
]

/** Opens the app's piece selection on `address`; says what became of it. */
function openOn(address: string) {
  window.history.replaceState(null, '', address)
  const entries = window.history.length
  const seeks: number[] = []
  const { result } = renderHook(() =>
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
  expect(result.current.selected?.id).toBe('alpha')
  return {
    address: window.location.pathname + window.location.search,
    newEntries: window.history.length - entries,
    seeks,
  }
}

describe('the address of the piece a link opened (#20)', () => {
  it('gains the book in place and keeps the bar', () => {
    expect(openOn('/p/alpha?bar=7')).toEqual({
      address: `/p/alpha?book=${BOOK}&bar=7`,
      newEntries: 0,
      seeks: [6],
    })
  })

  it('gains the book in place when the link names no bar', () => {
    expect(openOn('/p/alpha')).toEqual({
      address: `/p/alpha?book=${BOOK}`,
      newEntries: 0,
      seeks: [],
    })
  })

  it('is left alone when it names the book already', () => {
    expect(openOn(`/p/alpha?bar=7&book=${BOOK}`)).toEqual({
      address: `/p/alpha?bar=7&book=${BOOK}`,
      newEntries: 0,
      seeks: [6],
    })
  })
})
