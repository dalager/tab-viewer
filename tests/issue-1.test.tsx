// Issue #1: a .sbk whose packed song file name holds '#' or '?' still loads.
// The zip entry must be found by the song URL's full href, which keeps the
// name verbatim; new URL().pathname would cut it at the '#'/'?'.

import { type Blob, resolveObjectURL } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { packSongbook } from '@/lib/sbk'
import { fetchSongbook } from '@/lib/songbook'

const ORIGIN = 'https://tabs.example'
const SBK = `${ORIGIN}/books/hash-book.sbk`

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('window', { location: { origin: ORIGIN } })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** Packs one song under `fileName` into a .sbk and serves it as the book. */
function serveSbk(fileName: string): Uint8Array {
  const bytes = new TextEncoder().encode(`gp5-bytes-for:${fileName}`)
  fetchMock.mockResolvedValue(
    new Response(
      packSongbook({ songs: [{ url: fileName, title: 'Chorus #1' }] }, { [fileName]: bytes }) as Uint8Array<ArrayBuffer>,
    ),
  )
  return bytes
}

describe('packed songs whose file name holds "#" or "?" (#1)', () => {
  it.each(['tabs/chorus#1.gp5', 'tabs/song?2.gp5'])('loads "%s" and serves its bytes', async (fileName) => {
    const expected = serveSbk(fileName)

    const book = await fetchSongbook(SBK)
    expect(book.tabs).toHaveLength(1)
    expect(new Uint8Array(await blobAt(book.tabs[0].file).arrayBuffer())).toEqual(expected)

    book.release()
  })
})

/** The blob a blob URL made by the book points at. */
function blobAt(url: string): Blob {
  const blob = resolveObjectURL(url)
  if (!blob) throw new Error(`${url} does not resolve`)
  return blob
}