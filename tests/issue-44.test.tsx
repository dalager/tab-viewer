// Issue #44 guard: a folder-style collection URL keeps its query when the
// app builds the document to fetch, so a folder address carrying an auth
// token or cache-buster fetches collection.json with that query, and the
// folder and .json spellings of one collection ask for the same address.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCollection } from '@/lib/collectionClient'

const EASY = { collection: 1, name: 'Easy pieces', books: [] }
const FOLDER_WITH_TOKEN = new URL('https://store.example/easy/?token=abc')
const FOLDER = new URL('https://store.example/easy/')

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** The host answers every address with the same collection document. */
function serve() {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(EASY)))
}

describe('a folder collection URL carrying a query (#44)', () => {
  it('asks for collection.json with the query the folder address carries', async () => {
    serve()
    const result = await fetchCollection(FOLDER_WITH_TOKEN)
    expect(result.status).toBe('ready')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://store.example/easy/collection.json?token=abc',
      { cache: 'no-cache' },
    )
  })

  it('requests the same address as the .json spelling of the folder', async () => {
    serve()
    await fetchCollection(FOLDER_WITH_TOKEN)
    await fetchCollection(new URL('https://store.example/easy/collection.json?token=abc'))
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'https://store.example/easy/collection.json?token=abc',
      'https://store.example/easy/collection.json?token=abc',
    ])
  })

  it('leaves a folder without a query alone', async () => {
    serve()
    await fetchCollection(FOLDER)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('https://store.example/easy/collection.json', {
      cache: 'no-cache',
    })
  })
})