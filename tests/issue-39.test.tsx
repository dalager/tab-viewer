// @vitest-environment jsdom
// Issue #39 guard: a corrupted saved-collection url must not crash the app at
// startup. parseSaved promises "anything unreadable counts as no collections"
// (savedCollections.ts), so an entry whose url cannot be parsed is dropped and
// the startup tree (useCollections -> Collections -> useCollectionListings)
// mounts normally, without the junk being written back to storage.

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmptyLibrary } from '@/components/EmptyLibrary'
import { useCollections } from '@/hooks/useCollections'
import { COLLECTIONS_KEY, parseSaved } from '@/lib/savedCollections'
import type { UseSongbooks } from '@/hooks/useSongbooks'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

beforeEach(() => {
  localStorage.clear()
  // A collection that is reached lists itself, so the fetch stays off the network.
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: true, text: () => Promise.resolve(JSON.stringify({ collection: 1, name: 'Fetched', books: [] })) }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const GOOD = { url: 'https://songs.example/collection.json', name: 'Real' }
const JUNK = '[{"url":"not a url","name":"Junk"},{"url":"https://songs.example/collection.json","name":"Real"}]'

const songbooks: UseSongbooks = {
  active: null,
  remembered: [],
  status: 'idle',
  error: null,
  load: async () => null,
  openFile: async () => null,
  unload: () => {},
  forget: () => {},
  clearAll: () => {},
}

/** The empty-library startup, wired as App wires it. */
function Harness() {
  const collections = useCollections(null)
  return <EmptyLibrary songbooks={songbooks} collections={collections} onLoaded={() => {}} onOpenFile={() => {}} />
}

describe('a corrupt saved-collection url (#39)', () => {
  it('drops the unreadable entry instead of keeping it', () => {
    expect(parseSaved(JUNK)).toEqual([GOOD])
  })

  it('starts the app normally over corrupted storage, and does not write the junk back', () => {
    localStorage.setItem(COLLECTIONS_KEY, JUNK)

    render(<Harness />)

    // The app mounted instead of being torn down by the invalid url.
    expect(screen.getByRole('heading', { name: 'Load a songbook' })).toBeDefined()
    // The good collection is still listed; the junk one is gone.
    expect(screen.getByLabelText(GOOD.name)).toBeDefined()
    expect(screen.queryByLabelText('Junk')).toBeNull()

    // The persist effect no longer rewrites the junk entry into storage.
    const stored = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) ?? '[]') as { url: string }[]
    expect(stored.map((c) => c.url)).toEqual([GOOD.url])
  })
})