// @vitest-environment jsdom
// Issue #9 guard: a bar a link asked for is applied once, on the first render
// of its piece — the request serves that one navigation. When the reader
// abandons it before the piece ever renders (a manual pick moves the selection
// away), the request must die with the navigation: opening the piece later by
// hand must not call seekToBar. A request that does reach its piece still
// jumps exactly once, and later re-renders leave the reader where they are.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
})

type SelectionOptions = Parameters<typeof usePieceSelection>[0]

const BOOK = 'https://tabs.example/books/demo/songbook.json'

function piece(id: string): TabEntry {
  return { id, book: BOOK, title: id, artist: '', ext: 'gp', file: `${BOOK}/${id}.gp` }
}

/** One songbook: q1 opens first, p1 is the bar link's target, r1 is picked by hand. */
const TABS = [piece('q1'), piece('p1'), piece('r1')]

/**
 * Back landing somewhere: the browser changes the address first, then fires
 * popstate — the app follows history from there, never from pushState itself.
 */
function backTo(address: string): void {
  act(() => {
    window.history.pushState(null, '', address)
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
  })
}

/** Mounts the hook wired the way App wires it, plus the render steps it drives. */
function openSession(startLink: SelectionOptions['startLink']) {
  const seeks: number[] = []
  const options: SelectionOptions = {
    startLink,
    tabs: TABS,
    bookUrl: BOOK,
    settled: true,
    loadBook: async () => null,
    renderVersion: 0,
    seekToBar: (index) => {
      seeks.push(index)
    },
  }
  const { result, rerender } = renderHook((props: SelectionOptions) => usePieceSelection(props), {
    initialProps: options,
  })
  /** The score drawing the open piece: renderVersion ticks, as it does in App. */
  function drawn(version: number): void {
    options.renderVersion = version
    rerender(options)
  }
  return { result, drawn, seeks }
}

describe('pending bars serve their one navigation (#9)', () => {
  it('does not jump when a piece whose bar request was abandoned is opened by hand later', () => {
    const { result, drawn, seeks } = openSession({ id: 'q1', bar: null, book: null })

    // The app shows q1, and q1 renders once.
    drawn(1)
    expect(seeks).toEqual([])

    // Back lands on /p/p1?bar=3: the request is stored and p1 selected, but
    // p1 has not rendered yet.
    backTo('/p/p1?bar=3')
    expect(result.current.selected?.id).toBe('p1')
    expect(seeks).toEqual([])

    // Before p1 renders, the reader picks r1 from the sidebar or palette —
    // a plain select(); the address sync never fires popstate. Then r1 renders.
    act(() => {
      result.current.select({ id: 'r1', book: BOOK })
    })
    expect(result.current.selected?.id).toBe('r1')
    drawn(2)
    expect(seeks).toEqual([])

    // Much later the reader opens p1 by hand — no link, no bar asked for —
    // and p1 renders. The abandoned request must stay dead: nothing seeks.
    act(() => {
      result.current.select({ id: 'p1', book: BOOK })
    })
    drawn(3)
    expect(result.current.selected?.id).toBe('p1')
    expect(seeks).toEqual([])
  })

  it('jumps once when a Back with a bar reaches its piece, and not on later re-renders', () => {
    const { result, drawn, seeks } = openSession({ id: 'q1', bar: null, book: null })
    drawn(1)

    backTo('/p/p1?bar=3')
    expect(result.current.selected?.id).toBe('p1')
    // Nothing before the piece's first render.
    expect(seeks).toEqual([])

    // p1 renders: the link's bar applies now, once.
    drawn(2)
    expect(seeks).toEqual([2])

    // Later re-renders (zoom, tracks, layout) leave the reader where they are.
    drawn(3)
    expect(seeks).toEqual([2])
  })

  it('applies the start link\'s bar once on the piece\'s first render', () => {
    const { drawn, seeks } = openSession({ id: 'p1', bar: 3, book: null })

    // Nothing has rendered yet: no jump.
    expect(seeks).toEqual([])

    drawn(1)
    expect(seeks).toEqual([2])

    drawn(2)
    expect(seeks).toEqual([2])
  })
})