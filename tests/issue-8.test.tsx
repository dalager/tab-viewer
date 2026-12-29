// @vitest-environment jsdom
// Issue #8 guard: tab titles repeat (src/lib/importedTabs.ts notes ids are
// random "since titles repeat"), and cmdk identifies list items by their
// value string. Two same-titled rows must keep separate identities, so the
// palette highlights exactly one row, ArrowDown walks between consecutive
// distinct pieces, Enter opens the piece the user navigated to, and search
// keeps matching titles alone — never the piece identity stored as the row's
// value, which carries the book URL.

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TabCommandPalette } from '@/components/TabCommandPalette'
import { IMPORTED_BOOK, type PieceRef } from '@/lib/pieces'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

const BOOK = 'https://tabs.example/demo.sbk'

const TABS: TabEntry[] = [
  // An imported piece and a bundled piece sharing a title, then a third with
  // a distinct one: the shape the issue describes.
  { book: IMPORTED_BOOK, id: 'imp-1', title: 'Bohemian Rhapsody', artist: '', ext: 'gpx', file: 'blob:imp-1' },
  { book: BOOK, id: 'q-1', title: 'Bohemian Rhapsody', artist: '', ext: 'gp5', file: `${BOOK}#q-1` },
  { book: BOOK, id: 'o-1', title: 'Other Song', artist: '', ext: 'gp4', file: `${BOOK}#o-1` },
]

// cmdk scrolls the selected row into view and measures the list with a
// ResizeObserver; jsdom provides neither.
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** Opens the palette as App does and hands back its rows and selection. */
async function openPalette(onSelect: (piece: PieceRef) => void) {
  render(<TabCommandPalette tabs={TABS} open onOpenChange={() => {}} onSelect={onSelect} />)
  // Flush cmdk's deferred scheduler so the initial selection lands.
  await act(async () => {})

  const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[cmdk-item]'))
  const selectedIndex = () =>
    rows()
      .map((el, i) => (el.getAttribute('aria-selected') === 'true' ? i : -1))
      .filter((i) => i >= 0)
  const input = () => document.querySelector<HTMLInputElement>('[cmdk-input]')!

  const press = async (key: string) => {
    await act(async () => {
      fireEvent.keyDown(input(), { key })
    })
    await act(async () => {})
  }
  const type = async (value: string) => {
    await act(async () => {
      fireEvent.change(input(), { target: { value } })
    })
    await act(async () => {})
  }

  return { rows, selectedIndex, press, type }
}

describe('TabCommandPalette with duplicate titles (#8)', () => {
  it('highlights exactly one of the two same-titled rows', async () => {
    const palette = await openPalette(() => {})

    expect(palette.rows()).toHaveLength(3)
    expect(palette.selectedIndex()).toHaveLength(1)
  })

  it('walks between the duplicates with ArrowDown and opens the walked-to piece with Enter', async () => {
    const onSelect = vi.fn<(piece: PieceRef) => void>()
    const palette = await openPalette(onSelect)

    const start = palette.selectedIndex()[0]
    await palette.press('ArrowDown')
    const afterFirst = palette.selectedIndex()
    // One row only, and a different one than before: navigation moved.
    expect(afterFirst).toHaveLength(1)
    expect(afterFirst[0]).not.toBe(start)

    await palette.press('ArrowDown')
    const afterSecond = palette.selectedIndex()
    expect(afterSecond).toHaveLength(1)
    expect(afterSecond[0]).not.toBe(afterFirst[0])

    await palette.press('Enter')
    // Enter opened the piece on the row selection had reached, not the first
    // duplicate: the last row, "Other Song".
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'o-1' }))
  })

  it('still finds pieces by title', async () => {
    const palette = await openPalette(() => {})

    // Both same-titled pieces answer to their title.
    await palette.type('Bohemian')
    expect(palette.rows().filter((el) => el.textContent?.includes('Bohemian Rhapsody'))).toHaveLength(2)

    // A title unique to one piece leaves that piece alone.
    await palette.type('Other Song')
    expect(palette.rows()).toHaveLength(1)
    expect(palette.rows()[0].textContent).toContain('Other Song')
  })

  it('matches titles only, never the book URL inside each row identity', async () => {
    const palette = await openPalette(() => {})

    // 'exam' appears in the book URL every row carries and in no title:
    // nothing may answer to it, and the empty state must show.
    await palette.type('exam')
    expect(palette.rows()).toHaveLength(0)
    expect(document.querySelector('[cmdk-empty]')).not.toBeNull()

    // Clearing the query brings every piece back.
    await palette.type('')
    expect(palette.rows()).toHaveLength(3)
  })
})