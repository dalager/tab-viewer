// @vitest-environment jsdom
// Issue #110 guard: a .sbk whose songbook.json sits in a folder must open and
// resolve its songs to the entries in that folder, even when the folder name
// holds '#', '?' or a '%XX' sequence, which a URL would read as a hash, a
// query or an escape. A plain folder name and a book at the zip root still load.

import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSongbook } from '@/lib/songbook'

const enc = (s: string) => new TextEncoder().encode(s)

const blobs: Blob[] = []
beforeEach(() => {
  blobs.length = 0
  URL.createObjectURL = (blob) => `blob:mock/${blobs.push(blob as Blob) - 1}`
  URL.revokeObjectURL = () => {}
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** Serves a zip with the book and one song under `folder` ('' for the root). */
function serveBook(folder: string, song: Uint8Array) {
  const prefix = folder ? `${folder}/` : ''
  const zip = zipSync({
    [`${prefix}songbook.json`]: enc(JSON.stringify({ version: 1, songs: [{ url: 'a.gp5' }] })),
    [`${prefix}a.gp5`]: song,
  })
  vi.stubGlobal('fetch', async () => new Response(zip, { status: 200 }))
}

describe('a songbook zip with its book inside a folder', () => {
  it.each(['plain', 'a#b', 'a?b', 'x%41', 'x%zz', 'a b', ''])(
    'opens with the folder %j',
    async (folder) => {
      const song = new Uint8Array([1, 2, 3])
      serveBook(folder, song)
      const book = await fetchSongbook('https://example.com/book.sbk')
      expect(book.tabs).toHaveLength(1)
      expect(book.tabs[0]?.file).toMatch(/^blob:/)
      expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(song)
    },
  )
})

describe('a folder name read by earlier builds as a URL', () => {
  it('still finds songs stored under the decoded folder', async () => {
    const zip = zipSync({
      'x%41/songbook.json': enc(JSON.stringify({ version: 1, songs: [{ url: 'a.gp5' }] })),
      'xA/a.gp5': new Uint8Array([1]),
    })
    vi.stubGlobal('fetch', async () => new Response(zip, { status: 200 }))
    const book = await fetchSongbook('https://example.com/book.sbk')
    expect(book.tabs[0]?.file).toMatch(/^blob:/)
  })

  it('prefers the decoded folder when both entries exist', async () => {
    const zip = zipSync({
      'x%41/songbook.json': enc(JSON.stringify({ version: 1, songs: [{ url: 'a.gp5' }] })),
      'x%41/a.gp5': new Uint8Array([2]),
      'xA/a.gp5': new Uint8Array([1]),
    })
    vi.stubGlobal('fetch', async () => new Response(zip, { status: 200 }))
    await fetchSongbook('https://example.com/book.sbk')
    expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(new Uint8Array([1]))
  })

  it("still reads a '\\' in the folder as a separator", async () => {
    const zip = zipSync({
      'w\\d/songbook.json': enc(JSON.stringify({ version: 1, songs: [{ url: 'a.gp5' }] })),
      'w/d/a.gp5': new Uint8Array([1]),
    })
    vi.stubGlobal('fetch', async () => new Response(zip, { status: 200 }))
    const book = await fetchSongbook('https://example.com/book.sbk')
    expect(book.tabs[0]?.file).toMatch(/^blob:/)
  })
})
