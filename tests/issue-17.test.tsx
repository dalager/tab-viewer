// @vitest-environment jsdom
// Issue #17 guard: picking the already-open piece — the sidebar row button
// and the palette call select even for the selected piece — must still
// count as a selection request. What the hook owes its caller, the load
// effect in App's useShowPiece: the open piece reaches it as a change, so
// the score reloads from its top and a piece whose load failed (a 503
// leaving "Could not load this piece") retries when picked again. Switching
// pieces keeps working, and a re-render that is not a selection request
// must not reload the piece either.

import { act, cleanup, renderHook } from '@testing-library/react'
import { useEffect } from 'react'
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

/** One songbook: q1 opens first, p1 can be picked after it. */
const TABS = [piece('q1'), piece('p1')]

/**
 * The hook wired the way App wires it, plus the one thing App asks of the
 * open piece: useShowPiece loads it into the score whenever it arrives as a
 * change. `loads` records every such load by the file it loaded.
 */
function openSession(startLink: SelectionOptions['startLink'], tabs: TabEntry[] = TABS) {
  const loads: string[] = []
  const options: SelectionOptions = {
    startLink,
    tabs,
    bookUrl: BOOK,
    settled: true,
    loadBook: async () => null,
    renderVersion: 0,
    seekToBar: () => {},
  }
  const { result, rerender } = renderHook((props: SelectionOptions) => {
    const selection = usePieceSelection(props)
    useEffect(() => {
      if (selection.selected) loads.push(selection.selected.file)
    }, [selection.selected])
    return selection
  }, { initialProps: options })
  /** A re-render that is not a selection request: same props, as a zoom tick. */
  function redraw(): void {
    rerender(options)
  }
  /** The app's delete flow rebuilds the list, keeping surviving entries' identity. */
  function replaceTabs(next: TabEntry[]): void {
    rerender({ ...options, tabs: next })
  }
  return { result, redraw, replaceTabs, loads }
}

describe('picking the open piece again (#17)', () => {
  it('counts re-picking the open piece as a selection and loads it again', () => {
    const { result, loads } = openSession({ id: 'q1', bar: null, book: null })

    // The start link opened q1, and the score loaded it once.
    expect(result.current.selected?.id).toBe('q1')
    expect(loads).toEqual([TABS[0].file])

    // The reader picks q1 again — hoping the failed load retries. The piece
    // must arrive at the caller as a change, unchanged in content, so it
    // loads a second time.
    act(() => {
      result.current.select(TABS[0])
    })
    expect(result.current.selected).toEqual(TABS[0])
    expect(loads).toEqual([TABS[0].file, TABS[0].file])
  })

  it('still switches pieces, loading each pick once', () => {
    const { result, loads } = openSession({ id: 'q1', bar: null, book: null })
    expect(loads).toEqual([TABS[0].file])

    act(() => {
      result.current.select(TABS[1])
    })
    expect(result.current.selected?.id).toBe('p1')
    expect(loads).toEqual([TABS[0].file, TABS[1].file])

    act(() => {
      result.current.select(TABS[0])
    })
    expect(result.current.selected?.id).toBe('q1')
    expect(loads).toEqual([TABS[0].file, TABS[1].file, TABS[0].file])
  })

  it('does not load the piece when the app merely re-renders', () => {
    const { redraw, loads } = openSession({ id: 'q1', bar: null, book: null })
    expect(loads).toEqual([TABS[0].file])

    redraw()
    redraw()
    expect(loads).toEqual([TABS[0].file])
  })

  it('does not load the piece when another piece leaves the list', () => {
    const { result, replaceTabs, loads } = openSession({ id: 'q1', bar: null, book: null })
    expect(loads).toEqual([TABS[0].file])

    // The sidebar X button on p1 removes an unrelated piece: a new list
    // holding q1's entry itself, which is not a selection request.
    replaceTabs(TABS.filter((t) => t.id !== 'p1'))
    expect(result.current.selected?.id).toBe('q1')
    expect(loads).toEqual([TABS[0].file])
  })

  it('does not load the piece when the list shifts around it', () => {
    const tabs = [piece('lead'), piece('q1'), piece('p1')]
    const { result, replaceTabs, loads } = openSession({ id: 'q1', bar: null, book: null }, tabs)
    expect(loads).toEqual([tabs[1].file])

    // Removing the entry before the open one shifts its index without
    // touching the entry: the open piece must stay as it was.
    replaceTabs(tabs.filter((t) => t.id !== 'lead'))
    expect(result.current.selected?.id).toBe('q1')
    expect(loads).toEqual([tabs[1].file])
  })
})