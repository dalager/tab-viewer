/**
 * Packs pieces into a new .sbk: a songbook.json listing them plus each file
 * under tabs/, the same layout as the bundled songbooks/*.sbk.
 */

import { packSongbook } from '@/lib/sbk'
import { idAllocator, SONGBOOK_SCHEMA, SONGBOOK_VERSION, slugify } from '@/lib/songbook'
import { errorMessage, fetchBytes } from '@/lib/utils'
import type { TabEntry } from '@/types'

interface ExportRequest {
  name: string
  description: string
  tabs: TabEntry[]
  /** Compress for a download; skip it for a copy kept in this browser. */
  compress: boolean
  /** Pack a songbook holding no pieces, e.g. re-saving one that loaded empty. */
  allowEmpty?: boolean
}

/** Every piece's bytes, in order. Every file is a URL (blob: for imports and .sbk pieces). */
function readAll(tabs: TabEntry[]): Promise<Uint8Array[]> {
  return Promise.all(
    tabs.map((tab) =>
      fetchBytes(tab.file).catch((e: unknown) => {
        throw new Error(`"${tab.title}" could not be read (${errorMessage(e)})`)
      }),
    ),
  )
}

/**
 * The manifest's song list and the files it points at. Ids are fresh, from
 * the titles: imports carry opaque "imported-<uuid>" ones.
 */
function layOut(tabs: TabEntry[], bytes: Uint8Array[]) {
  const uniqueId = idAllocator()
  const files: Record<string, Uint8Array> = {}
  const songs = tabs.map((tab, i) => {
    const id = uniqueId(slugify(tab.title) || `song-${i + 1}`)
    const url = `tabs/${id}.${tab.ext}`
    files[url] = bytes[i]
    return { id, title: tab.title, ...(tab.artist && { artist: tab.artist }), url }
  })
  return { songs, files }
}

function checkRequest({ name, tabs, allowEmpty }: ExportRequest): string {
  const title = name.trim()
  if (!title) throw new Error('give the songbook a name')
  if (tabs.length === 0 && !allowEmpty) throw new Error('select at least one piece')
  return title
}

export async function exportSongbook(request: ExportRequest): Promise<File> {
  const title = checkRequest(request)
  const { tabs, compress } = request
  const { songs, files } = layOut(tabs, await readAll(tabs))
  const description = request.description.trim()

  const manifest = {
    $schema: SONGBOOK_SCHEMA,
    songbook: SONGBOOK_VERSION,
    name: title,
    ...(description && { description }),
    songs,
  }
  const zip = packSongbook(manifest, files, compress ? 6 : 0)
  return new File([zip as Uint8Array<ArrayBuffer>], `${slugify(title) || 'songbook'}.sbk`, {
    type: 'application/zip',
  })
}

/** Hands the file to the browser as a download. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  // Revoking straight away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
