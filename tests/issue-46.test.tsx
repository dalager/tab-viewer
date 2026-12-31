// Issue #46 guard: a .sbk packed by a DOS-era tool stores its entry names
// with '\' separators ('books\songbook.json' plus 'books\tabs\air.gp5').
// The book must unpack and open through the ordinary paths — here fetched
// by fetchSongbook, which sniffs the bytes — with its packed song served
// from the zip, whether the manifest sits in a folder or at the root.
// Names that really hold a '\' keep working as they did: a top-level
// folder named 'weird\dir' (zipped on Linux or macOS with '/' separators),
// and a top-level file named 'a\b.gp5' whose song url percent-encodes it.
// A zip that holds no manifest must still be refused however its names
// are packed.

import { type Blob, resolveObjectURL } from 'node:buffer'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSongbook } from '@/lib/songbook'

const ORIGIN = 'https://tabs.example'
const SBK = `${ORIGIN}/books/packed.sbk`

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: ORIGIN } })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const text = (s: string) => new TextEncoder().encode(s)

/** The book under test: one packed song and, at most, one linked song. */
const BOOK = {
  songbook: 1,
  name: 'Windows-era packer',
  songs: [{ url: 'tabs/air.gp5', title: 'Air' }],
}

/** Answers the book request with a zip holding these entries. */
function serveZip(entries: Record<string, Uint8Array>): void {
  fetchMock.mockResolvedValue(new Response(zipSync(entries) as Uint8Array<ArrayBuffer>))
}

describe('a .sbk packed with backslash separators (#46)', () => {
  it('opens the book and serves its packed song from the zip', async () => {
    const air = text('fake tab bytes')
    serveZip({
      'books\\songbook.json': text(JSON.stringify(BOOK)),
      'books\\tabs\\air.gp5': air,
    })

    const book = await fetchSongbook(SBK)

    expect(book.name).toBe('Windows-era packer')
    expect(book.tabs[0].file).toMatch(/^blob:/)
    expect(new Uint8Array(await blobAt(book.tabs[0].file).arrayBuffer())).toEqual(air)
    book.release()
  })

  it('opens a root-manifest book whose song names use backslash separators', async () => {
    const air = text('fake tab bytes')
    serveZip({
      'songbook.json': text(JSON.stringify(BOOK)),
      'tabs\\air.gp5': air,
    })

    const book = await fetchSongbook(SBK)

    expect(new Uint8Array(await blobAt(book.tabs[0].file).arrayBuffer())).toEqual(air)
    book.release()
  })

  it('still opens the same book packed with forward slashes', async () => {
    const air = text('fake tab bytes')
    serveZip({
      'books/songbook.json': text(JSON.stringify(BOOK)),
      'books/tabs/air.gp5': air,
    })

    const book = await fetchSongbook(SBK)

    expect(new Uint8Array(await blobAt(book.tabs[0].file).arrayBuffer())).toEqual(air)
    book.release()
  })

  it('still opens a book whose top folder is named with a literal backslash', async () => {
    // '\' is a legal character in a file name on Linux and macOS, and a zip
    // made there keeps it in the entry names, with '/' as the separator.
    serveZip({
      'weird\\dir/songbook.json': text(
        JSON.stringify({
          songbook: 1,
          name: 'Odd folder',
          songs: [{ url: 'https://other.example/gigue.gp5', title: 'Gigue' }],
        }),
      ),
    })

    const book = await fetchSongbook(SBK)

    expect(book.tabs[0].file).toBe('https://other.example/gigue.gp5')
  })

  it('still opens a book whose top-level song name really holds a backslash', async () => {
    // A zip made on Linux or macOS can store a top-level file named
    // 'a\b.gp5' with no '/' at all; the manifest's url percent-encodes the
    // backslash, and the song must be served from that exact entry.
    const odd = text('odd name bytes')
    serveZip({
      'songbook.json': text(
        JSON.stringify({
          songbook: 1,
          name: 'Odd name',
          songs: [{ url: 'a%5Cb.gp5', title: 'Odd' }],
        }),
      ),
      'a\\b.gp5': odd,
    })

    const book = await fetchSongbook(SBK)

    expect(new Uint8Array(await blobAt(book.tabs[0].file).arrayBuffer())).toEqual(odd)
    book.release()
  })

  it('still refuses a zip that holds no songbook.json, however its names are packed', async () => {
    serveZip({ 'books\\tabs\\air.gp5': text('x') })
    await expect(fetchSongbook(SBK)).rejects.toThrow('no songbook.json inside')

    // Deeper than the single top-level folder the format allows.
    serveZip({ 'books\\tabs\\songbook.json': text('x') })
    await expect(fetchSongbook(SBK)).rejects.toThrow('no songbook.json inside')
  })
})

/** The blob a blob URL made by the book points at. */
function blobAt(url: string): Blob {
  const blob = resolveObjectURL(url)
  if (!blob) throw new Error(`${url} does not resolve`)
  return blob
}