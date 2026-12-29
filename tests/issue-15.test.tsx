// @vitest-environment jsdom
// Issue #15 guard: the initial listing of imported pieces reads the store
// through a transaction whose view is frozen when the transaction is created.
// A piece imported while that listing is still in flight must survive its
// resolution — it stays in `imported`, still stored — and a piece deleted
// meanwhile must stay deleted, not come back from the stale snapshot. With
// nothing changing in flight, the listing still loads what is stored, oldest
// first.

import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useImportedTabs } from '@/hooks/useImportedTabs'
import { putImported } from '@/lib/importedTabs'
import type { ImportedRecord } from '@/lib/importedTabs'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)
afterEach(() => {
  vi.unstubAllGlobals()
})

// jsdom implements no blob URLs; the hook only needs them as opaque strings,
// one per listed piece.
let blobCount = 0
beforeEach(() => {
  URL.createObjectURL = () => `blob:mock/${blobCount++}`
  URL.revokeObjectURL = () => {}
})

/** A real Guitar Pro 5 piece from the bundled book, so an import parses. */
function gp5File(): File {
  const sbk = path.resolve(import.meta.dirname, '../songbooks/bach-for-guitar.sbk')
  const tab = unzipSync(new Uint8Array(fs.readFileSync(sbk)))['tabs/my-jazz-lick.gp5']
  if (!tab) throw new Error('tabs/my-jazz-lick.gp5 not found in the bundled songbook')
  const bytes = tab.buffer.slice(tab.byteOffset, tab.byteOffset + tab.byteLength) as ArrayBuffer
  return new File([bytes], 'my-jazz-lick.gp5')
}

/** A piece as an earlier session would have left it in the store. */
function storedPiece(id: string, addedAt: number): ImportedRecord {
  return { id, title: id, artist: '', ext: 'gp5', addedAt, bytes: new ArrayBuffer(4) }
}

/**
 * An IndexedDB stand-in with the semantics the issue relies on: a
 * transaction sees the store as it was when the transaction was created, so
 * a listing opened before an import cannot contain the imported record.
 * Writes commit at once. `hold` keeps every listing's answer in flight until
 * `release` — the window a slow cold-start read opens in production.
 */
function memoryIndexedDb() {
  const live = new Map<string, ImportedRecord>()
  const held: Array<() => void> = []
  let holding = false

  /** A request that succeeds later: db.ts wraps requests in promises. */
  const done = <T,>(result: T): IDBRequest<T> => {
    const request = { result } as IDBRequest<T>
    setTimeout(() => request.onsuccess?.(new Event('success')), 0)
    return request
  }

  const db = {
    objectStoreNames: { contains: () => true },
    close: () => {},
    transaction: () => {
      // IndexedDB freezes the transaction's view here: a commit that lands
      // while the transaction runs stays invisible to it.
      const snapshot = new Map(live)
      return {
        objectStore: () => ({
          getAll: () => {
            const request = { result: [...snapshot.values()] } as IDBRequest<ImportedRecord[]>
            const deliver = () => request.onsuccess?.(new Event('success'))
            if (holding) held.push(deliver)
            else queueMicrotask(deliver)
            return request
          },
          put: (record: ImportedRecord) => {
            live.set(record.id, record)
            return done(record.id)
          },
          delete: (id: string) => {
            live.delete(id)
            return done(undefined)
          },
        }),
      }
    },
  }

  return {
    /** The ids the store holds now, as the next transaction would see them. */
    storedIds: () => [...live.keys()],
    hold: () => {
      holding = true
    },
    release: () => {
      for (const deliver of held.splice(0)) deliver()
    },
    open: () => {
      const request: { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void } = {
        result: db,
      }
      setTimeout(() => {
        request.onupgradeneeded?.()
        request.onsuccess?.()
      }, 0)
      return request
    },
  }
}

/** Lets the timers and promises the fake schedules run, inside act. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

describe('useImportedTabs while the initial listing is in flight (#15)', () => {
  it('keeps a piece imported while the listing was in flight when the stale listing lands', async () => {
    const idb = memoryIndexedDb()
    idb.hold()
    vi.stubGlobal('indexedDB', idb)

    const { result } = renderHook(() => useImportedTabs())
    await settle()
    // The listing is still in flight, so nothing is listed or ready yet.
    expect(result.current.ready).toBe(false)
    expect(result.current.imported).toEqual([])

    // The user imports a piece: it is stored and joins the state…
    let ids: string[] = []
    await act(async () => {
      ids = await result.current.importFiles([gp5File()])
    })
    const id = ids[0]
    expect(id).toMatch(/^imported-/)
    expect(result.current.imported.map((t) => t.id)).toContain(id)
    expect(idb.storedIds()).toContain(id)
    expect(result.current.ready).toBe(false)

    // …and the held listing, whose snapshot predates the import, lands.
    await act(async () => {
      idb.release()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // The piece stays listed, with its blob URL, and stays stored.
    expect(result.current.ready).toBe(true)
    expect(result.current.imported.map((t) => t.id)).toContain(id)
    const piece = result.current.imported.find((t) => t.id === id)
    expect(piece?.file).toMatch(/^blob:mock\//)
    expect(idb.storedIds()).toContain(id)
  })

  it('keeps a piece deleted while the listing was in flight out of the list the stale listing brings', async () => {
    const idb = memoryIndexedDb()
    idb.hold()
    vi.stubGlobal('indexedDB', idb)
    // A piece an earlier session stored: the held listing's snapshot holds it.
    const seeded = storedPiece('seeded-piece', 1)
    await putImported(seeded)

    const { result } = renderHook(() => useImportedTabs())
    await settle()
    expect(result.current.ready).toBe(false)

    // The user deletes the stored piece while the listing is still in flight.
    await act(async () => {
      await result.current.removeImported(seeded.id)
    })
    expect(idb.storedIds()).not.toContain(seeded.id)

    await act(async () => {
      idb.release()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // The stale snapshot must not put the deleted piece back.
    expect(result.current.ready).toBe(true)
    expect(result.current.imported.map((t) => t.id)).not.toContain(seeded.id)
    expect(idb.storedIds()).not.toContain(seeded.id)
  })

  it('still lists what is stored, oldest first, when nothing changes while it is in flight', async () => {
    const idb = memoryIndexedDb()
    idb.hold()
    vi.stubGlobal('indexedDB', idb)
    // Stored newest-first, so the order can only come from the listing's sort.
    await putImported(storedPiece('newer', 20))
    await putImported(storedPiece('older', 10))

    const { result } = renderHook(() => useImportedTabs())
    await settle()
    expect(result.current.ready).toBe(false)

    await act(async () => {
      idb.release()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(result.current.ready).toBe(true)
    expect(result.current.imported.map((t) => t.id)).toEqual(['older', 'newer'])
  })
})