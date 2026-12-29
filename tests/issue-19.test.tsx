// @vitest-environment jsdom
// Issue #19 guard: stepping while nothing is selected — imports listed but the
// start/remembered songbook still fetching — must wrap from "before the list":
// Next-piece takes the first piece, Previous the last one. Clamping the
// missing index to 0 made Next skip the first piece entirely.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { IMPORTED_BOOK } from '@/lib/pieces'
import type { TabEntry } from '@/types'

afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})

function imported(id: string): TabEntry {
  return {
    book: IMPORTED_BOOK,
    id,
    title: id,
    artist: 'someone',
    ext: 'gp',
    file: `blob:fake/${id}`,
  }
}

/** The startup state: imports on offer, the start link's book still fetching. */
const TABS = [imported('first-song'), imported('second-song'), imported('third-song')]
const START_LINK = {
  id: 'still-fetching',
  bar: null,
  book: 'https://example.com/books/on-the-way/songbook.json',
}

describe('next/previous piece with nothing selected (#19)', () => {
  it('steps forward to the first piece, not the second', () => {
    const { result } = renderHook(() =>
      usePieceSelection({
        startLink: START_LINK,
        tabs: TABS,
        bookUrl: null,
        settled: false,
        loadBook: async () => null,
        renderVersion: 0,
        seekToBar: () => {},
      }),
    )

    // Nothing is selected yet: the start link names a piece that is not on offer.
    expect(result.current.selected).toBeNull()

    act(() => {
      result.current.goToPiece(1)
    })
    expect(result.current.selected?.id).toBe('first-song')
  })

  it('steps back to the last piece', () => {
    const { result } = renderHook(() =>
      usePieceSelection({
        startLink: START_LINK,
        tabs: TABS,
        bookUrl: null,
        settled: false,
        loadBook: async () => null,
        renderVersion: 0,
        seekToBar: () => {},
      }),
    )

    act(() => {
      result.current.goToPiece(-1)
    })
    expect(result.current.selected?.id).toBe('third-song')
  })
})