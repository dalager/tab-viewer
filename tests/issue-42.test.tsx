// @vitest-environment jsdom
// Issue #42 guard: a freshly loaded book opens the open piece's id in it only
// when the two books may be the same music. A piece's id is only unique
// within its book, so opening a hosted book that merely shares the open
// piece's slug must open that book's first piece; the carry-over stays for
// targets that name no book, and for books opened from a file in this browser
// — the user's own copies — including the export flow
// tests/e2e/export-import.spec.ts pins, where a copy's piece reopens in the
// book it was copied from. These tests drive the real usePieceSelection,
// opening a book the way App does: the book swap and onBookLoaded are queued
// in one tick, so a single render pass sees both.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { parseLocation } from '@/lib/permalink'
import { pieceKey } from '@/lib/pieces'
import { type Songbook, parseSongbook } from '@/lib/songbook'

const BOOK_A = 'https://host-a.test/songbooks/a.json'
const BOOK_B = 'https://host-b.test/songbooks/b.json'
const COPY = 'local:cello-copy'
const SOURCE = 'https://host.test/songbooks/source.sbk'
const OTHER_COPY = 'local:other-copy'

/** Songbook A: holds 'air' and nothing else. */
const BOOK = parseSongbook(
  { songbook: 1, name: 'Songs A', songs: [{ url: 'tabs/air.gp5', title: 'Air' }] },
  new URL(BOOK_A),
)

/** Songbook B: unrelated, but its second piece collides with A's 'air'. */
const COLLIDING_BOOK = parseSongbook(
  {
    songbook: 1,
    name: 'Unrelated collection B',
    songs: [
      { url: 'tabs/prelude.gp5', title: 'Prelude' },
      { url: 'tabs/air.gp5', title: 'Air (B)' },
    ],
  },
  new URL(BOOK_B),
)

/**
 * A copy opened from a file: one exported piece. A .sbk's songs resolve
 * against a placeholder origin inside the zip, as in openSbk.
 */
const COPY_BOOK = parseSongbook(
  { songbook: 1, name: 'Cello only', songs: [{ url: 'tabs/prelude.gp5', title: 'Prelude' }] },
  new URL(COPY),
  new URL('/', 'https://sbk.invalid/'),
)

/** The hosted book the copy was exported from: 'prelude' is not its first piece. */
const SOURCE_BOOK = parseSongbook(
  {
    songbook: 1,
    name: 'Source',
    songs: [
      { url: 'tabs/arpeggios.gp5', title: 'Arpeggios' },
      { url: 'tabs/prelude.gp5', title: 'Prelude' },
    ],
  },
  new URL(SOURCE),
)

/** Another copy from a file, so its first piece tells carry-over from jumping. */
const OTHER_COPY_BOOK = parseSongbook(
  {
    songbook: 1,
    name: 'Other copy',
    songs: [
      { url: 'tabs/arpeggios.gp5', title: 'Arpeggios' },
      { url: 'tabs/prelude.gp5', title: 'Prelude' },
    ],
  },
  new URL(OTHER_COPY),
  new URL('/', 'https://sbk.invalid/'),
)

/** The app on `start`, with a button that opens `next` in one tick. */
function Harness({ start, next }: { start: Songbook; next: Songbook }) {
  const [book, setBook] = useState(start)
  const selection = usePieceSelection({
    startLink: parseLocation(),
    tabs: book.tabs,
    bookUrl: book.url,
    settled: true,
    loadBook: async () => null,
    renderVersion: 0,
    seekToBar: () => {},
  })
  return (
    <div>
      <span>piece={selection.selectedKey ?? 'none'}</span>
      <button
        onClick={() => {
          setBook(next)
          selection.onBookLoaded(next)
        }}
      >
        open next
      </button>
    </div>
  )
}

/** Renders the app at `address`, on `start`, ready to open `next`. */
function openAt(address: string, start: Songbook, next: Songbook): void {
  window.history.replaceState(null, '', address)
  render(<Harness start={start} next={next} />)
}

/** Clicks the button that opens the next book, in one tick. */
function openNext(): void {
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'open next' }))
  })
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(cleanup)

describe('which piece a freshly loaded book opens (#42)', () => {
  it('opens the new book\'s first piece when the open target names another book', () => {
    openAt(`/p/air?book=${BOOK_A}`, BOOK, COLLIDING_BOOK)
    expect(screen.getByText(`piece=${pieceKey({ book: BOOK_A, id: 'air' })}`)).toBeTruthy()

    openNext()

    // The carry-over is for the same book or a copy of it, not for any book
    // with the same slug: B's first piece opens, and the address follows it.
    expect(screen.getByText(`piece=${pieceKey({ book: BOOK_B, id: 'prelude' })}`)).toBeTruthy()
    expect(window.location.pathname + window.location.search).toBe(`/p/prelude?book=${BOOK_B}`)
  })

  it('still carries a target that names no book over to the new book', () => {
    openAt('/p/air', BOOK, COLLIDING_BOOK)
    expect(screen.getByText(`piece=${pieceKey({ book: BOOK_A, id: 'air' })}`)).toBeTruthy()

    openNext()

    // A link without ?book= matches the piece with that id in whichever
    // book has it, so B's 'air' still carries over.
    expect(screen.getByText(`piece=${pieceKey({ book: BOOK_B, id: 'air' })}`)).toBeTruthy()
  })

  it('keeps the open piece when a copy is opened back in the book it came from', () => {
    // The export flow tests/e2e/export-import.spec.ts pins: the reader is on
    // a piece in a copy opened from a file and opens the book it was copied
    // from. That book has the open piece too, so it stays open rather than
    // jumping to its first piece.
    openAt(`/p/prelude?book=${COPY}`, COPY_BOOK, SOURCE_BOOK)
    expect(screen.getByText(`piece=${pieceKey({ book: COPY, id: 'prelude' })}`)).toBeTruthy()

    openNext()

    expect(screen.getByText(`piece=${pieceKey({ book: SOURCE, id: 'prelude' })}`)).toBeTruthy()
  })

  it('keeps the open piece when a copy from a file is opened over a hosted book', () => {
    // The same trust in the other direction: the reader's piece carries into
    // the user's own copy when the copy has it, instead of jumping to the
    // copy's first piece.
    openAt(`/p/prelude?book=${SOURCE}`, SOURCE_BOOK, OTHER_COPY_BOOK)
    expect(screen.getByText(`piece=${pieceKey({ book: SOURCE, id: 'prelude' })}`)).toBeTruthy()

    openNext()

    expect(screen.getByText(`piece=${pieceKey({ book: OTHER_COPY, id: 'prelude' })}`)).toBeTruthy()
  })
})