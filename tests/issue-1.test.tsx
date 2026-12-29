// Issue #1: a .sbk looks each packed song up by the name its href carries.
// A name holding '#' or '?' must be found in the zip whole, while a listing
// whose '?' or '#' suffix is not part of the name keeps loading from the
// entry before it, as it always has.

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

const bytesOf = (name: string) => new TextEncoder().encode(`bytes of ${name}`)

/** Answers the book request with a .sbk packing `packed` under its full name. */
function serveBook(listed: string, packed = listed) {
  fetchMock.mockResolvedValue(
    new Response(
      packSongbook(
        { songs: [{ url: listed, title: 'Chorus #1' }] },
        { [packed]: bytesOf(packed) },
      ) as Uint8Array<ArrayBuffer>,
    ),
  )
}

describe('song names holding "#" or "?" inside a .sbk (#1)', () => {
  it.each(['tabs/chorus#1.gp5', 'tabs/song?2.gp5'])(
    'serves %s from the zip instead of calling it missing',
    async (name) => {
      serveBook(name)
      const tab = (await fetchSongbook(SBK)).tabs[0]

      expect(tab.title).toBe('Chorus #1')
      expect(tab.file).toMatch(/^blob:/)
      expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(bytesOf(name))
    },
  )

  it('still reads a name the manifest writes percent-encoded', async () => {
    serveBook('tabs/chorus%231.gp5', 'tabs/chorus#1.gp5')
    const tab = (await fetchSongbook(SBK)).tabs[0]

    expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(
      bytesOf('tabs/chorus#1.gp5'),
    )
  })

  it.each([
    ['tabs/a.gp5?v=2', 'tabs/a.gp5'], // a query the URL parser cuts off
    ['tabs/a.gp5?', 'tabs/a.gp5'], // a bare trailing question mark
    ['tabs/b.gp5#c%zz', 'tabs/b.gp5'], // a fragment holding a malformed escape
  ])('still serves the listing %s from the entry %s the parse ends at', async (listed, packed) => {
    serveBook(listed, packed)
    const tab = (await fetchSongbook(SBK)).tabs[0]

    expect(new Uint8Array(await blobAt(tab.file).arrayBuffer())).toEqual(bytesOf(packed))
  })

  it('refuses a name neither form of holds, as before', async () => {
    serveBook('tabs/gone#1.gp5', 'tabs/here.gp5')

    await expect(fetchSongbook(SBK)).rejects.toThrow(
      '"Chorus #1": tabs/gone is not in the songbook file',
    )
  })
})

/** The blob a blob URL made by the book points at. */
function blobAt(url: string): Blob {
  const blob = resolveObjectURL(url)
  if (!blob) throw new Error(`${url} does not resolve`)
  return blob
}