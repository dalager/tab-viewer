// Issue #5 guard: a .sbk file opened from disk must reach this browser's
// storage in every context the app targets, plain http:// included — where
// window.crypto exists but crypto.randomUUID does not, since MDN documents it
// as secure-context only. Opening such a file ends in a `local:` book URL whose
// bytes come back out again, the way the sibling import path (newImportId)
// already falls back in that environment.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLocalSongbook, storeLocalSongbook } from '@/lib/localSongbooks'

afterEach(() => vi.unstubAllGlobals())

/** A request that has already succeeded: db.ts wraps requests in promises. */
function done<T>(result: T): IDBRequest<T> {
  const request = { result } as IDBRequest<T>
  setTimeout(() => request.onsuccess?.(new Event('success')), 0)
  return request
}

/** An IndexedDB kept in memory: enough of the real thing for the app's database. */
function memoryIndexedDb(): IDBFactory {
  const rows = new Map<string, unknown>()
  const stores = new Set<string>()
  // The upgrade handler reads `result`, so it is there before any handler runs.
  const opened = {
    result: {
      objectStoreNames: { contains: (name: string) => stores.has(name) },
      createObjectStore: (name: string) => {
        stores.add(name)
        return {}
      },
      transaction: () => ({
        objectStore: () => ({
          put: (record: { id: string }) => {
            rows.set(record.id, record)
            return done(record.id)
          },
          get: (key: string) => done(rows.get(key)),
          delete: (key: string) => {
            rows.delete(key)
            return done(undefined)
          },
        }),
      }),
      close: () => {},
    },
    onupgradeneeded: undefined as (() => void) | undefined,
    onsuccess: undefined as (() => void) | undefined,
  }
  return {
    open: () => {
      setTimeout(() => {
        opened.onupgradeneeded?.()
        opened.onsuccess?.()
      }, 0)
      return opened
    },
  } as unknown as IDBFactory
}

const songbookFile = () => new File([new Uint8Array([1, 2, 3])], 'bach.sbk')

describe('opening a .sbk file', () => {
  it('stores the file on a page whose crypto has no randomUUID, as on plain http', async () => {
    vi.stubGlobal('indexedDB', memoryIndexedDb())
    // A non-secure context: the browser hands out a crypto, just without the
    // method this used to call unguarded.
    vi.stubGlobal('crypto', {})

    const url = await storeLocalSongbook(songbookFile())

    expect(url).toMatch(/^local:[0-9a-z]+-[0-9a-z]+$/)
    expect(new Uint8Array(await readLocalSongbook(url))).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('gives a stored file an address of its own when randomUUID is there', async () => {
    vi.stubGlobal('indexedDB', memoryIndexedDb())

    const url = await storeLocalSongbook(songbookFile())

    expect(url).toMatch(/^local:[0-9a-f-]{36}$/)
  })
})