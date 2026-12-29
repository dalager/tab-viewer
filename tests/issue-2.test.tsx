// Issue #2 guard: the URL parser keeps a bare "%" in a pathname verbatim, and
// decoding one afterwards threw an opaque "URI malformed" that aborted the
// whole load — a hosted book, a .sbk and a collection alike. What the modules
// promise instead: a stray "%" is read as the literal character the manifest
// wrote (a packed song still resolves to its bytes), a collection names a book
// it cannot read by its position, and a properly encoded "%" keeps loading.

import { type Blob, resolveObjectURL } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseCollection } from '@/lib/collection'
import { packSongbook } from '@/lib/sbk'
import { fetchSongbook, parseSongbook } from '@/lib/songbook'

const ORIGIN = 'https://tabs.example'
const BOOK = `${ORIGIN}/books/main.json`
const DOCUMENT = new URL('https://example.com/books/collection.json')

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: ORIGIN } })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** Answers the book request with these bytes. */
function serve(body: Uint8Array | object): void {
  const bytes = body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body))
  fetchMock.mockResolvedValue(new Response(bytes as Uint8Array<ArrayBuffer>))
}

/** Packs a .sbk listing `listed` and holding the song under its literal name. */
function serveSbk(listed: string, packed = listed): void {
  serve(
    packSongbook(
      { songs: [{ url: listed, title: 'Cool' }] },
      { [packed]: new TextEncoder().encode(`bytes of ${packed}`) },
    ) as Uint8Array<ArrayBuffer>,
  )
}

const bytesOf = (name: string) => new TextEncoder().encode(`bytes of ${name}`)

describe('a hosted songbook whose song URL holds a stray "%"', () => {
  it('loads the song under the name its file really has, instead of refusing the book', async () => {
    serve({ songbook: 1, songs: [{ url: 'https://host/tabs/100%.gp5' }] })
    const book = await fetchSongbook(BOOK)
    expect(book.tabs[0]).toMatchObject({ title: '100%', ext: 'gp5' })
  })

  it('keeps loading songs whose stray "%" never reaches the file name', () => {
    // The file name decoded fine before, so these books loaded; the fix must
    // not start refusing them.
    const book = parseSongbook(
      { songs: [{ url: 'https://host/a%zz/b.gp5' }, { url: 'https://host/a%zz/' }] },
      new URL(BOOK),
    )
    expect(book.tabs.map((tab) => tab.title)).toEqual(['b', 'Song 2'])
  })

  it('still loads a song whose "%" is properly encoded', () => {
    const book = parseSongbook({ songs: [{ url: 'https://host/tabs/100%25 cool.gp5' }] }, new URL(BOOK))
    expect(book.tabs[0]).toMatchObject({ title: '100% cool', ext: 'gp5' })
  })
})

describe('a .sbk whose song name holds a stray "%"', () => {
  it('resolves the packed song to its bytes, by the name the manifest wrote', async () => {
    serveSbk('tabs/100% cool.gp5')
    const tab = (await fetchSongbook(BOOK)).tabs[0]

    expect(tab.title).toBe('Cool')
    expect(tab.file).toMatch(/^blob:/)
    expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(bytesOf('tabs/100% cool.gp5'))
  })

  it('resolves a name whose stray "%" sits in an earlier segment too', async () => {
    serveSbk('tabs/a%bb/cool.gp5')
    const tab = (await fetchSongbook(BOOK)).tabs[0]

    expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(bytesOf('tabs/a%bb/cool.gp5'))
  })

  it('still serves a manifest that percent-encodes the "%" properly', async () => {
    serveSbk('tabs/100%25 cool.gp5', 'tabs/100% cool.gp5')
    const tab = (await fetchSongbook(BOOK)).tabs[0]

    expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(bytesOf('tabs/100% cool.gp5'))
  })
})

describe('a collection book URL holding a malformed escape', () => {
  it('calls a nameless book by its position instead of refusing the document', () => {
    const collection = parseCollection({ collection: 1, books: [{ url: 'https://x.com/%zz.sbk' }] }, DOCUMENT)
    expect(collection.books[0].name).toBe('Book 1')
  })

  it('does the same for a relative name whose space is encoded after the stray "%"', () => {
    const collection = parseCollection({ collection: 1, books: [{ url: '50% off.sbk' }] }, DOCUMENT)
    expect(collection.books[0].name).toBe('Book 1')
  })

  it('still names a book whose URL decodes after its file', () => {
    const collection = parseCollection({ collection: 1, books: [{ url: 'https://x.com/week%201.sbk' }] }, DOCUMENT)
    expect(collection.books[0].name).toBe('week 1')
  })
})

/** The blob a blob URL made by the book points at. */
function blobAt(url: string): Blob {
  const blob = resolveObjectURL(url)
  if (!blob) throw new Error(`${url} does not resolve`)
  return blob
}