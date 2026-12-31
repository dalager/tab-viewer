// Issue #52 guard: when the host answers 200 but the body transfer breaks
// mid-read, fetchCollection reports the failure with the document's address,
// like every other failure path in the module, not a bare rejection message.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCollection } from '@/lib/collectionClient'

const DOC = new URL('https://store.example/easy/collection.json')
const EASY = { collection: 1, name: 'Easy pieces', books: [] }

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** A body that starts fine and then breaks mid-transfer, like a dropped connection. */
function brokenBody(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"collection": 1, "name": "Tra'))
      // The host sent 200 and the headers; the connection dies before the body finishes.
      setTimeout(() => controller.error(new TypeError('network error')), 0)
    },
  })
}

/** The message a collection that cannot be read gives. */
async function errorOf(url: URL): Promise<string | undefined> {
  const result = await fetchCollection(url)
  return result.status === 'error' ? result.error : undefined
}

describe('a collection whose body breaks mid-read (#52)', () => {
  it('reports the failure with the document named', async () => {
    fetchMock.mockResolvedValue(
      new Response(brokenBody(), { status: 200, statusText: 'OK' }),
    )
    expect(await errorOf(DOC)).toContain(DOC.href)
  })

  it('still reads a document whose body arrives whole', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(EASY)))
    const result = await fetchCollection(DOC)
    expect(result).toEqual({
      status: 'ready',
      collection: { name: 'Easy pieces', books: [] },
    })
  })
})