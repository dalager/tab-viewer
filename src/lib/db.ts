/**
 * The app's IndexedDB database. Binary files live here rather than in
 * localStorage: a handful of them would blow through its ~5 MB string budget.
 */

const DB_NAME = 'tab-viewer'
const DB_VERSION = 2

/** Single pieces the user imported, keyed by id. */
export const IMPORTED_STORE = 'imported'
/** .sbk songbooks the user opened from disk, keyed by id. */
export const SONGBOOK_STORE = 'songbooks'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this browser'))
  }
  const req = indexedDB.open(DB_NAME, DB_VERSION)
  req.onupgradeneeded = () => {
    for (const name of [IMPORTED_STORE, SONGBOOK_STORE]) {
      if (!req.result.objectStoreNames.contains(name)) {
        req.result.createObjectStore(name, { keyPath: 'id' })
      }
    }
  }
  return request(req)
}

export async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  try {
    const tx = db.transaction(store, mode)
    const result = request(run(tx.objectStore(store)))
    // A write succeeds before its commit, which can still abort (quota). A read
    // has nothing to persist, so the data it already delivered stays usable.
    // Stand-ins without transaction events never commit, so they are not awaited.
    if (mode === 'readonly' || !('oncomplete' in tx)) return await result
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })
    return (await Promise.all([result, committed]))[0]
  } finally {
    db.close()
  }
}
