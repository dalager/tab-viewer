import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type CollectionResult, fetchCollection, listings } from '@/lib/collectionClient'
import type { SavedCollection } from '@/lib/savedCollections'

/** The results without that collection's, so it reads as loading again. */
function withoutResult(
  results: Record<string, CollectionResult>,
  url: string,
): Record<string, CollectionResult> {
  return Object.fromEntries(Object.entries(results).filter(([key]) => key !== url))
}

/** Counts one more fetch for that url and returns its number, so a response can tell whether a newer fetch started since. */
function countFetch(fetches: Record<string, number>, url: string): number {
  const count = (fetches[url] ?? 0) + 1
  fetches[url] = count
  return count
}

/**
 * What each saved collection lists right now. They are fetched when the
 * picker mounts and whenever the saved list changes, each on its own, so a
 * slow or broken one does not hold up the rest.
 */
export function useCollectionListings(saved: SavedCollection[]) {
  const [results, setResults] = useState<Record<string, CollectionResult>>({})
  /** How many fetches each collection has had; only the newest fetch's response commits. */
  const fetchCounts = useRef<Record<string, number>>({})

  /** Starts one fetch, keeping its result only while no newer fetch for that url has started since. */
  const fetchOne = useCallback((url: string) => {
    const count = countFetch(fetchCounts.current, url)
    void fetchCollection(new URL(url)).then((result) => {
      if (fetchCounts.current[url] === count) setResults((prev) => ({ ...prev, [url]: result }))
    })
  }, [])

  useEffect(() => {
    // The counts object is never replaced, so holding it here is the same one
    // fetchOne reads; the cleanup retires this run's fetches, so a
    // saved-list change cannot let a slow response land after the newer
    // run's for the same collection.
    const counts = fetchCounts.current
    for (const { url } of saved) {
      fetchOne(url)
    }
    return () => {
      for (const { url } of saved) countFetch(counts, url)
    }
  }, [saved, fetchOne])

  /** Fetches this collection again, showing it as loading meanwhile. */
  const retry = useCallback((url: string) => {
    setResults((prev) => withoutResult(prev, url))
    fetchOne(url)
  }, [fetchOne])

  return { listings: useMemo(() => listings(saved, results), [saved, results]), retry }
}