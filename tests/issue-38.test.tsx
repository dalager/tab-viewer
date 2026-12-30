// @vitest-environment jsdom
// Issue #38 guard: asking for the songbook that is already open is a
// disturbance-free no-op. With an imported piece open, clicking the open
// book's own row — or resubmitting its URL — must leave that piece open and
// storage and the address bar as they were, fetch nothing, and still dismiss
// the Songbooks dialog. A book that was not open still loads, fetches and
// selects its first piece, as always. These tests drive the real
// SongbookDialog with the real useSongbooks and usePieceSelection wired the
// way App wires them; only fetch is stubbed.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SongbookDialog } from '@/components/SongbookDialog'
import type { UseCollections } from '@/hooks/useCollections'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { useSongbooks } from '@/hooks/useSongbooks'
import { parseLocation } from '@/lib/permalink'
import { IMPORTED_BOOK, pieceKey } from '@/lib/pieces'
import type { TabEntry } from '@/types'

const ACTIVE_KEY = 'tab-viewer:songbook'
const REMEMBERED_KEY = 'tab-viewer:songbooks'
const SELECTED_KEY = 'tab-viewer:selected'
const MAIN = 'http://localhost/books/main/songbook.json'
const OTHER = 'http://localhost/books/other/songbook.json'

/** An imported piece, shaped the way useImportedTabs lists it. */
const IMPORT: TabEntry = {
  book: IMPORTED_BOOK,
  id: 'my-import',
  title: 'My import',
  artist: '',
  ext: 'gp5',
  file: 'blob:http://localhost/my-import',
}

function manifest(name: string, songs: { url: string; title: string }[]): Response {
  const bytes = new TextEncoder().encode(JSON.stringify({ songbook: 1, name, songs }))
  return new Response(bytes as Uint8Array<ArrayBuffer>)
}

/** Counts every fetch, so a test can tell a load from a no-op. */
const fetches = vi.fn(async (input: string | URL | Request) => {
  const url = String(input)
  if (url === MAIN) {
    return manifest('Main book', [
      { url: '/books/main/tabs/one.gp5', title: 'One' },
      { url: '/books/main/tabs/two.gp5', title: 'Two' },
    ])
  }
  if (url === OTHER) {
    return manifest('Other book', [{ url: '/books/other/tabs/first.gp5', title: 'First' }])
  }
  throw new Error(`unexpected fetch of ${url}`)
})

beforeEach(() => {
  localStorage.clear()
  fetches.mockClear()
  vi.stubGlobal('fetch', fetches)
  // Radix's dialog needs a ResizeObserver, which jsdom lacks.
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The session the dialog starts from: `activeUrl` open, `selectedKey` the open piece. */
function seed(activeUrl: string, selectedKey: string | null): void {
  localStorage.setItem(ACTIVE_KEY, activeUrl)
  localStorage.setItem(
    REMEMBERED_KEY,
    JSON.stringify([
      { url: MAIN, name: 'Main book', description: 'the main book' },
      { url: OTHER, name: 'Other book', description: 'the other book' },
    ]),
  )
  if (selectedKey) localStorage.setItem(SELECTED_KEY, selectedKey)
  window.history.replaceState(null, '', '/')
}

const NO_COLLECTIONS: UseCollections = {
  saved: [],
  error: null,
  adding: false,
  add: async () => false,
  remove: () => {},
}

/** The dialog wired the way App wires it, with the open piece on show. */
function Host({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const [startLink] = useState(() => parseLocation())
  const songbooks = useSongbooks(null)
  const book = songbooks.active
  const allTabs = useMemo(() => (book ? [IMPORT, ...book.tabs] : [IMPORT]), [book])
  const selection = usePieceSelection({
    startLink,
    tabs: allTabs,
    bookUrl: book?.url ?? null,
    settled: songbooks.status !== 'loading',
    loadBook: songbooks.load,
    renderVersion: 0,
    seekToBar: () => {},
  })
  return (
    <div>
      <span>piece={selection.selectedKey ?? 'none'}</span>
      <SongbookDialog
        open
        onOpenChange={onOpenChange}
        songbooks={songbooks}
        collections={NO_COLLECTIONS}
        onLoaded={selection.onBookLoaded}
        onOpenFile={() => {}}
      />
    </div>
  )
}

/** Lets the fetches and the post-commit effects (storage, address bar) land. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

/** The dialog showing its remembered row for the book that is already open. */
async function renderWithBookLoaded(onOpenChange: (open: boolean) => void): Promise<void> {
  render(<Host onOpenChange={onOpenChange} />)
  await screen.findByRole('button', { name: /Unload/ })
  await settle()
}

describe('re-asking for the open book (#38)', () => {
  it('leaves an imported piece open, and dismisses, when its own book is clicked again', async () => {
    seed(MAIN, pieceKey(IMPORT))
    const onOpenChange = vi.fn()
    await renderWithBookLoaded(onOpenChange)

    const address = window.location.pathname
    const history = window.history.length
    const fetched = fetches.mock.calls.length

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Main book/ }))
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // The book was already open: nothing fetched, and the dialog still dismisses.
    expect(fetches).toHaveBeenCalledTimes(fetched)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    // …the import is still open, with storage and the address as they were.
    expect(screen.getByText(`piece=${pieceKey(IMPORT)}`)).toBeTruthy()
    expect(localStorage.getItem(SELECTED_KEY)).toBe(pieceKey(IMPORT))
    expect(window.location.pathname).toBe(address)
    expect(window.history.length).toBe(history)
  })

  it('leaves an imported piece open, and dismisses, when its own book is submitted again', async () => {
    seed(MAIN, pieceKey(IMPORT))
    const onOpenChange = vi.fn()
    await renderWithBookLoaded(onOpenChange)

    const address = window.location.pathname
    const history = window.history.length
    const fetched = fetches.mock.calls.length

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Songbook URL'), { target: { value: MAIN } })
      fireEvent.click(screen.getByRole('button', { name: /^Load$/ }))
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(fetches).toHaveBeenCalledTimes(fetched)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.getByText(`piece=${pieceKey(IMPORT)}`)).toBeTruthy()
    expect(localStorage.getItem(SELECTED_KEY)).toBe(pieceKey(IMPORT))
    expect(window.location.pathname).toBe(address)
    expect(window.history.length).toBe(history)
  })

  it('still loads, fetches and selects for a book that was not open', async () => {
    seed(OTHER, pieceKey({ book: OTHER, id: 'first' }))
    const onOpenChange = vi.fn()
    await renderWithBookLoaded(onOpenChange)

    const fetched = fetches.mock.calls.length

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Main book/ }))
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // Main was not open: it fetches, becomes the loaded book, the open piece
    // follows it to Main's first piece, and the dialog dismisses.
    expect(fetches).toHaveBeenCalledTimes(fetched + 1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.getByText(`piece=${pieceKey({ book: MAIN, id: 'one' })}`)).toBeTruthy()
    expect(localStorage.getItem(SELECTED_KEY)).toBe(pieceKey({ book: MAIN, id: 'one' }))
  })
})