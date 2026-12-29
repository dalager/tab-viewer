// @vitest-environment jsdom
// Issue #4 guard: what opening the database owes its callers while another tab
// still holds a connection at the previous database version. Per spec, the open
// request fires `blocked` and stays pending until that older connection closes;
// nothing in this app closes other tabs' connections, so every call built on
// withStore - listImported, storeLocalSongbook, deleteLocalSongbook - must
// settle with an error instead of hanging forever in a loading state.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMPORTED_STORE, withStore } from '@/lib/db'
import { listImported } from '@/lib/importedTabs'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Generous for a loaded machine, short enough that a hang fails fast. */
const DEADLINE_MS = 1000

/** How a call ended: with a value, with an error, or still pending past the deadline. */
type Outcome = { status: 'fulfilled' | 'rejected' | 'hung'; value?: unknown; reason?: unknown }

/** Watches a promise the way its caller experiences it: did it settle in time, and how? */
async function settleWithin(promise: Promise<unknown>): Promise<Outcome> {
  return Promise.race([
    promise.then(
      (value) => ({ status: 'fulfilled' as const, value }),
      (reason: unknown) => ({ status: 'rejected' as const, reason }),
    ),
    new Promise<Outcome>((resolve) => setTimeout(() => resolve({ status: 'hung' }), DEADLINE_MS)),
  ])
}

/** An IndexedDB request stand-in: results ride on the object, completion arrives as an event. */
function requestStub(result?: unknown) {
  const req: Record<string, unknown> = { result, error: null }
  /** Runs one event the way a browser would: through the inline handler the code assigned. */
  const fire = (type: string): void => {
    const handler = req[`on${type}`]
    if (typeof handler === 'function') (handler as (event: { type: string }) => void)({ type })
  }
  return { req, fire }
}

/** A request already carrying its result, completing on the next tick. */
function doneRequest(result: unknown) {
  const stub = requestStub(result)
  setTimeout(() => stub.fire('success'), 0)
  return stub.req
}

/** The smallest IDBDatabase that satisfies withStore's happy path: one readable store. */
function fakeDatabase() {
  return {
    close() {},
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    transaction() {
      return { objectStore: () => ({ getAll: () => doneRequest([]) }) }
    },
  }
}

/** Stubs indexedDB as available and unobstructed: opens succeed on the next tick. */
function installWorkingIndexedDB(): void {
  vi.stubGlobal('indexedDB', {
    open() {
      const stub = requestStub(fakeDatabase())
      setTimeout(() => stub.fire('success'), 0)
      return stub.req
    },
  })
}

/**
 * Stubs indexedDB as blocked, the way a browser behaves while another tab keeps
 * its connection at the previous version open: the open request fires `blocked`
 * once and then stays pending forever, because that older tab never closes.
 */
function installBlockedIndexedDB(): void {
  vi.stubGlobal('indexedDB', {
    open() {
      const stub = requestStub()
      setTimeout(() => stub.fire('blocked'), 0)
      return stub.req
    },
  })
}

describe('opening the database while another tab may hold the old version (#4)', () => {
  it('settles normally when no tab blocks the open', async () => {
    installWorkingIndexedDB()

    // The control: proves the fake database works, so a failure below pins the bug.
    await expect(listImported()).resolves.toEqual([])
  })

  it('surfaces an error instead of hanging when another tab blocks the open', async () => {
    installBlockedIndexedDB()

    const listed = await settleWithin(listImported())
    const stored = await settleWithin(withStore(IMPORTED_STORE, 'readonly', (s) => s.getAll()))

    // Without the fix neither call settles: the UI stays in its loading state forever.
    expect(listed.status).not.toBe('hung')
    expect(stored.status).not.toBe('hung')
    // With the fix both reject, so callers can surface the error.
    expect(listed.status).toBe('rejected')
    expect(stored.status).toBe('rejected')
    expect(listed.reason).toBeInstanceOf(Error)
    expect(stored.reason).toBeInstanceOf(Error)
  })
})