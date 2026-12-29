import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteImported,
  importedRecord,
  importExtension,
  type ImportedRecord,
  listImported,
  putImported,
} from '@/lib/importedTabs'
import { IMPORTED_BOOK } from '@/lib/pieces'
import { errorMessage } from '@/lib/utils'
import { readScoreMetadata } from '@/score/metadata'
import type { TabEntry } from '@/types'

export { IMPORT_ACCEPT, IMPORT_EXTENSIONS } from '@/lib/importedTabs'


export interface UseImportedTabs {
  /** Imported pieces, oldest first. Empty until `ready`. */
  imported: TabEntry[]
  /** True once IndexedDB has been read, so a stored selection can be resolved. */
  ready: boolean
  /** Last failure message, cleared by the next successful import. */
  error: string | null
  /** Parses, stores and lists each file. Resolves to the ids that were added. */
  importFiles: (files: Iterable<File>) => Promise<string[]>
  removeImported: (id: string) => Promise<void>
}

function toEntry(record: ImportedRecord): TabEntry {
  return {
    book: IMPORTED_BOOK,
    id: record.id,
    title: record.title,
    artist: record.artist,
    ext: record.ext,
    // A blob URL, like a .sbk piece's, so every piece is loaded by fetching `file`.
    file: URL.createObjectURL(new Blob([record.bytes])),
  }
}

async function toRecord(file: File): Promise<ImportedRecord> {
  const ext = importExtension(file.name)
  const bytes = await file.arrayBuffer()
  let meta: { title: string; artist: string }
  try {
    meta = readScoreMetadata(bytes)
  } catch (e) {
    const reason = errorMessage(e)
    throw new Error(`${file.name}: could not be read (${reason})`)
  }
  return importedRecord({ name: file.name, ext, bytes }, meta)
}

/** Stores each file, collecting the entries added and a message per failure. */
async function storeAll(files: Iterable<File>): Promise<{ added: TabEntry[]; failures: string[] }> {
  const added: TabEntry[] = []
  const failures: string[] = []
  for (const file of files) {
    try {
      const record = await toRecord(file)
      await putImported(record)
      added.push(toEntry(record))
    } catch (e) {
      failures.push(errorMessage(e))
    }
  }
  return { added, failures }
}

/** The list without that piece, freeing its blob URL. */
function withoutImport(tabs: TabEntry[], id: string): TabEntry[] {
  const gone = tabs.find((t) => t.id === id)
  if (gone) URL.revokeObjectURL(gone.file)
  return tabs.filter((t) => t.id !== id)
}

/**
 * The records as listed, with the changes made while the listing was in
 * flight applied on top. An IndexedDB transaction snapshots the store when
 * it is created, so the listing cannot know of a piece imported meanwhile —
 * its entry is already in state — nor forget a piece deleted meanwhile.
 * Both changes have the last word over the stale snapshot.
 */
function listedWith(records: ImportedRecord[], prev: TabEntry[], deleted: Set<string>): TabEntry[] {
  const inState = new Map(prev.map((t) => [t.id, t]))
  // A piece whose put landed before the transaction was created is already
  // in state: keep that entry rather than listing it a second time.
  const listed = records
    .filter((r) => !deleted.has(r.id))
    .map((r) => inState.get(r.id) ?? toEntry(r))
  const listedIds = new Set(listed.map((t) => t.id))
  return [...listed, ...prev.filter((t) => !listedIds.has(t.id))]
}

/**
 * User-imported pieces, persisted in IndexedDB so they survive a reload.
 *
 * Each file is held in memory as a blob URL: they are small (a few hundred KB
 * at most), and it lets imports load exactly like songbook pieces.
 */
export function useImportedTabs(): UseImportedTabs {
  const [imported, setImported] = useState<TabEntry[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Ids deleted while the initial listing was in flight: its transaction
  // snapshotted the store before the deletes committed, so without this the
  // late listing would put the deleted pieces back.
  const deletedInFlight = useRef(new Set<string>())

  useEffect(() => {
    let cancelled = false
    listImported()
      .then((records) => {
        if (cancelled) return
        records.sort((a, b) => a.addedAt - b.addedAt)
        setImported((prev) => listedWith(records, prev, deletedInFlight.current))
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e))
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const importFiles = useCallback(async (files: Iterable<File>) => {
    const { added, failures } = await storeAll(files)
    if (added.length > 0) setImported((prev) => [...prev, ...added])
    setError(failures.length > 0 ? failures.join('\n') : null)
    return added.map((t) => t.id)
  }, [])

  const removeImported = useCallback(async (id: string) => {
    try {
      await deleteImported(id)
    } catch (e) {
      setError(errorMessage(e))
      return
    }
    deletedInFlight.current.add(id)
    setImported((prev) => withoutImport(prev, id))
  }, [])

  return { imported, ready, error, importFiles, removeImported }
}
