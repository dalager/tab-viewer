import { useCallback, useEffect, useState } from 'react'
import { migrationFor } from '@/lib/favorites'
import { type PieceRef, pieceKey } from '@/lib/pieces'

const STORAGE_KEY = 'tab-viewer:favorites'

function load(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? new Set(JSON.parse(raw)) : new Set()
  } catch {
    return new Set()
  }
}

/** A copy of the set with `key` added, or removed if it was there. */
function toggled(keys: Set<string>, key: string): Set<string> {
  const next = new Set(keys)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

/** The set stored under `raw`, or null when the payload cannot be read. */
function storedSet(raw: string | null): Set<string> | null {
  try {
    return raw === null ? new Set() : new Set(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Whether both sets hold exactly the same keys. */
function sameKeys(keys: Set<string>, other: Set<string>): boolean {
  if (keys.size !== other.size) return false
  for (const key of keys) if (!other.has(key)) return false
  return true
}

export interface Favorites {
  isFavorite: (piece: PieceRef) => boolean
  toggleFavorite: (piece: PieceRef) => void
}

/**
 * Starred pieces, by book and id, persisted to localStorage. `book` is the
 * loaded songbook's URL: favorites stored as bare ids by older versions are
 * attached to the first book that loads.
 */
export function useFavorites(book: string | null): Favorites {
  const [favorites, setFavorites] = useState<Set<string>>(load)

  // Adjusted during render so the migrated set is what the first paint sees.
  const migrated = migrationFor(favorites, book)
  if (migrated) setFavorites(migrated)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...favorites]))
    } catch {}
  }, [favorites])

  // Another tab's write must reach this tab, or the effect above would
  // serialize this tab's stale set over the fresher one (issue #23).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      const next = storedSet(event.newValue)
      if (next === null) return
      // Keeping `prev` when the keys match lets React bail out, so a tab
      // resyncing to a value it already holds does not write it back and
      // have the other tab resync to that in turn.
      setFavorites((prev) => (sameKeys(prev, next) ? prev : next))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const isFavorite = useCallback((piece: PieceRef) => favorites.has(pieceKey(piece)), [favorites])

  const toggleFavorite = useCallback((piece: PieceRef) => {
    setFavorites((prev) => toggled(prev, pieceKey(piece)))
  }, [])

  return { isFavorite, toggleFavorite }
}
