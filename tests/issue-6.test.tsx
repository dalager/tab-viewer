// @vitest-environment jsdom
// Issue #6 guard: touching localStorage can fail outright — a sandboxed embed
// without allow-same-origin throws SecurityError on every access, and private
// browsing or blocked site data throws QuotaExceededError on writes. Nothing
// that touches storage may escape React render or the commit phase uncaught
// (there is no error boundary anywhere): the hooks owe their caller what
// loadRemembered() promises for reads — degrade to "no remembering", never to
// a crash, and a book load that settles while writes are refused still
// commits. These tests mount the storage hooks together, wired the way
// App.tsx wires them, so every site App mounts is exercised at once.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCollections } from '@/hooks/useCollections'
import { useFavorites } from '@/hooks/useFavorites'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { useSongbooks } from '@/hooks/useSongbooks'
import { pieceKey } from '@/lib/pieces'
import { FIRST_VISIT_SONGBOOK, type Songbook } from '@/lib/songbook'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself. Spied storage and stubbed globals
// go back to the real thing between tests too.
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  localStorage.clear()
})

const DEMO_BOOK = 'https://tabs.example/books/demo/songbook.json'
/** Any requested URL resolves to this manifest, so the stubbed fetch serves one book. */
const MANIFEST = { songbook: 1, name: 'Demo book', songs: [{ url: 'tabs/air.gp5', title: 'Air' }] }
/** A star target of its own; favoriting does not depend on the open book. */
const STARRED = { book: DEMO_BOOK, id: 'air' }

function serveDemoBook(): void {
  const bytes = new TextEncoder().encode(JSON.stringify(MANIFEST))
  vi.stubGlobal('fetch', async () => new Response(bytes as Uint8Array<ArrayBuffer>))
}

/** From here on every storage write meets a full quota, as in private browsing. */
function refuseWrites(): void {
  const quota = (): never => {
    throw new DOMException(
      'The operation failed because the quota has been exceeded.',
      'QuotaExceededError',
    )
  }
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(quota)
}

/** Every access to storage throws, the way a sandboxed embed without allow-same-origin does. */
function blockStorage(): void {
  const blocked = (): never => {
    throw new DOMException('storage access is blocked for this document', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
}

interface SessionControls {
  /** The promise the load-demo button started, for the test to await. */
  pending?: Promise<Songbook | null>
}

/**
 * The storage-facing hooks wired the way App.tsx wires them: collections,
 * songbooks, favorites and piece selection in one session, with nothing
 * above any of them catching an error.
 */
function SessionHost({ controls }: { controls: SessionControls }) {
  const collections = useCollections(null)
  const songbooks = useSongbooks(null)
  const favorites = useFavorites(songbooks.active?.url ?? null)
  const selection = usePieceSelection({
    startLink: { id: null, bar: null, book: null },
    tabs: songbooks.active?.tabs ?? [],
    bookUrl: songbooks.active?.url ?? null,
    settled: songbooks.status !== 'loading',
    loadBook: songbooks.load,
    renderVersion: 0,
    seekToBar: () => {},
  })
  return (
    <div>
      <span>status={songbooks.status}</span>
      <span>book={songbooks.active?.url ?? 'none'}</span>
      <span>piece={selection.selectedKey ?? 'none'}</span>
      <span>collections={collections.saved.length}</span>
      <span>fav={favorites.isFavorite(STARRED) ? 'yes' : 'no'}</span>
      <button onClick={() => favorites.toggleFavorite(STARRED)}>star</button>
      <button
        onClick={() => {
          controls.pending = songbooks.load(DEMO_BOOK)
        }}
      >
        load-demo
      </button>
    </div>
  )
}

describe('storage refusing the app (#6)', () => {
  it('starts the session when every storage access throws', () => {
    blockStorage()
    const controls: SessionControls = {}

    render(<SessionHost controls={controls} />)

    // The session is up and degraded to no remembering: no book to start
    // with, no pieces, no collections, no stars — and no exception escaped
    // render or the commit phase (render() itself would have thrown).
    expect(screen.getByText('status=idle')).toBeTruthy()
    expect(screen.getByText('book=none')).toBeTruthy()
    expect(screen.getByText('piece=none')).toBeTruthy()
    expect(screen.getByText('collections=0')).toBeTruthy()
    expect(screen.getByText('fav=no')).toBeTruthy()
  })

  it('runs a first-visit session and stars a piece when every write is refused', async () => {
    serveDemoBook()
    refuseWrites()
    const controls: SessionControls = {}

    render(<SessionHost controls={controls} />)

    // The first-visit book still loads and commits as a whole; only its
    // persistence is lost, and the session stays alive around it.
    const startUrl = new URL(FIRST_VISIT_SONGBOOK, window.location.origin).href
    await screen.findByText(`book=${startUrl}`)
    expect(screen.getByText('status=ready')).toBeTruthy()
    await screen.findByText(`piece=${pieceKey({ book: startUrl, id: 'air' })}`)

    // Starring with a full quota is a routine action: it updates the session
    // without taking the app down.
    fireEvent.click(screen.getByRole('button', { name: 'star' }))
    expect(screen.getByText('fav=yes')).toBeTruthy()
    expect(screen.getByText('status=ready')).toBeTruthy()
  })

  it('commits a book load that settles while writes are refused', async () => {
    serveDemoBook()
    const controls: SessionControls = {}

    render(<SessionHost controls={controls} />)

    // The startup first-visit load commits while storage still works.
    await screen.findByText('status=ready')

    // Writes are refused from here on, as the next load settles.
    refuseWrites()

    fireEvent.click(screen.getByRole('button', { name: 'load-demo' }))
    let outcome:
      | { kind: 'resolved'; url: string | null }
      | { kind: 'rejected'; name: string }
      | null = null
    await act(async () => {
      try {
        const book = await controls.pending
        outcome = { kind: 'resolved', url: book?.url ?? null }
      } catch (e) {
        outcome = { kind: 'rejected', name: (e as Error)?.name ?? String(e) }
      }
    })

    // The load committed as a whole: it resolved to the book, the session is
    // ready on it, and the app stayed up — not half-committed with the
    // status stuck on loading and the promise rejected.
    expect(outcome).toMatchObject({ kind: 'resolved', url: DEMO_BOOK })
    await screen.findByText(`book=${DEMO_BOOK}`)
    expect(screen.getByText('status=ready')).toBeTruthy()
  })
})
