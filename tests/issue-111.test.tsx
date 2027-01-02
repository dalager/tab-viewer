// Issue #111 guard: a write to IndexedDB is only saved once its transaction
// commits. When the request succeeds but the commit aborts (for instance with
// QuotaExceededError), the write must reject with the transaction's error
// instead of reporting a save that never happened; a commit that goes through
// still resolves with the request's result.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { listImported, putImported } from '@/lib/importedTabs'
import type { ImportedRecord } from '@/lib/importedTabs'

afterEach(() => {
  vi.unstubAllGlobals()
})

const RECORD: ImportedRecord = {
  id: 'big',
  title: 'big',
  artist: '',
  ext: 'gp5',
  addedAt: 1,
  bytes: new ArrayBuffer(8),
}

/**
 * An IndexedDB stand-in following the spec's event order: the request's
 * "success" fires first, and the commit (complete or abort) comes after it.
 */
function indexedDbCommitting(outcome: 'complete' | 'abort') {
  const tx: {
    oncomplete: (() => void) | null
    onabort: (() => void) | null
    error: DOMException | null
    objectStore: () => { put: () => IDBRequest<IDBValidKey> }
  } = {
    oncomplete: null,
    onabort: null,
    error: null,
    objectStore: () => ({
      put: () => {
        const request = { result: 'big' } as IDBRequest<IDBValidKey>
        setTimeout(() => {
          request.onsuccess?.(new Event('success'))
          setTimeout(() => {
            if (outcome === 'complete') {
              tx.oncomplete?.()
            } else {
              tx.error = new DOMException('Quota exceeded', 'QuotaExceededError')
              tx.onabort?.()
            }
          }, 0)
        }, 0)
        return request
      },
    }),
  }
  const db = { close: () => {}, transaction: () => tx }
  return {
    open: () => {
      const request = { result: db } as unknown as IDBOpenDBRequest
      setTimeout(() => request.onsuccess?.(new Event('success')), 0)
      return request
    },
  }
}

describe('writing to the store when the commit aborts (#111)', () => {
  it('rejects with the transaction error when the commit aborts after the request succeeded', async () => {
    vi.stubGlobal('indexedDB', indexedDbCommitting('abort'))

    await expect(putImported(RECORD)).rejects.toMatchObject({ name: 'QuotaExceededError' })
  })

  it('resolves with the request result when the commit completes', async () => {
    vi.stubGlobal('indexedDB', indexedDbCommitting('complete'))

    await expect(putImported(RECORD)).resolves.toBe('big')
  })
})

describe('reading from the store when the transaction aborts afterwards (#111)', () => {
  it('still resolves with the records the read delivered', async () => {
    const tx = {
      oncomplete: null,
      onabort: null,
      error: null as DOMException | null,
      objectStore: () => ({
        getAll: () => {
          const request = { result: [RECORD] } as IDBRequest<ImportedRecord[]>
          setTimeout(() => {
            request.onsuccess?.(new Event('success'))
            tx.error = new DOMException('closed', 'AbortError')
            ;(tx.onabort as (() => void) | null)?.()
          }, 0)
          return request
        },
      }),
    }
    const db = { close: () => {}, transaction: () => tx }
    vi.stubGlobal('indexedDB', {
      open: () => {
        const request = { result: db } as unknown as IDBOpenDBRequest
        setTimeout(() => request.onsuccess?.(new Event('success')), 0)
        return request
      },
    })

    await expect(listImported()).resolves.toEqual([RECORD])
  })
})
