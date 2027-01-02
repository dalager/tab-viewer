/**
 * Songbooks: a JSON manifest, hosted at any URL, listing Guitar Pro and ChordPro files.
 *
 *   { "songbook": 1, "name": "…", "songs": [{ "url": "tabs/air.gp5", "title": "Air" }] }
 *
 * Song URLs resolve against the manifest's own URL, so a folder holding
 * songbook.json and its files is a complete, self-contained songbook. The
 * same folder zipped is a .sbk (see sbk.ts), which loads in one request.
 * The format is specified by public/schema/songbook-1.schema.json.
 */

import { isLocalBook, readLocalSongbook } from '@/lib/localSongbooks'
import { isZip, unpackSongbook } from '@/lib/sbk'
import { afterLast } from '@/lib/utils'
import type { TabEntry } from '@/types'

export interface Songbook {
  /** Absolute manifest or .sbk URL, or a `local:` one; the book's identity. */
  url: string
  name: string
  description?: string
  tabs: TabEntry[]
  /** Frees what the book holds in memory (a .sbk's blob URLs). Call when it is dropped. */
  release: () => void
}

/**
 * Song URLs inside a .sbk resolve against this placeholder origin; any that
 * still land on it are zip entries, and any that do not are ordinary links.
 */
const ZIP_ORIGIN = 'https://sbk.invalid'

/** The manifest format this app reads and writes, the manifest's `songbook` field. */
export const SONGBOOK_VERSION = 1

/** Where the schema for that format is published; exported manifests point at it. */
export const SONGBOOK_SCHEMA = 'https://tabviewer.dalagerlabs.com/schema/songbook-1.schema.json'

/**
 * Books offered with one click. The bundled starter book lives in the repo as
 * songbooks/bach-for-guitar.sbk (named for what it first held; links and
 * favourites use the URL, so it keeps it) and is published by scripts/copy-songbooks.mjs;
 * this is the only place the app knows it exists.
 */
export const SUGGESTED_SONGBOOKS = [
  { name: 'Starter pieces', url: '/songbooks/bach-for-guitar.sbk' },
]

/** Loaded on a visitor's very first visit, so the app does not open empty. */
export const FIRST_VISIT_SONGBOOK = SUGGESTED_SONGBOOKS[0].url

/** Resolve a user- or link-supplied book URL against this site. */
export function absoluteBookUrl(url: string): string {
  return new URL(url, window.location.origin).href
}

/** Shortest form of a book URL for links: a path when it lives on this site. */
export function shortBookUrl(url: string): string {
  const parsed = new URL(url, window.location.origin)
  return parsed.origin === window.location.origin
    ? `${parsed.pathname}${parsed.search}`
    : parsed.href
}

/** ASCII slug for ids and file names: "Suite Nº1" -> "suite-no1". */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Hands out unique ids: the second "air" becomes "air-2", the third "air-3". */
export function idAllocator(): (base: string) => string {
  // Track every id handed out, not just the bases asked for: an explicit id
  // like "air-2" may be one the allocator itself made for a repeated "air",
  // and would then be handed out again as if it were fresh.
  const taken = new Set<string>()
  return (base) => {
    let id = base
    for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`
    taken.add(id)
    return id
  }
}

/** The last path segment of a URL without its extension: "air" for /tabs/air.gp5. */
export function fileStem(url: URL): string {
  const last = decodeURIComponent(afterLast(url.pathname, '/'))
  return last.replace(/\.[^.]+$/, '')
}

/**
 * The URL's extension, taken from its last path segment alone: afterLast
 * returns the whole pathname when the separator is absent, so a url without
 * a dot ("/tabs/air", "/play?id=3", "/folder/") must not be asked for one —
 * it has none, and the pathname standing in for it would be a path fragment.
 */
function fileExt(url: URL): string {
  const last = afterLast(url.pathname, '/')
  return last.includes('.') ? afterLast(last, '.').toLowerCase() : ''
}

/** A string trimmed, or undefined when it is not a string or is blank. */
export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Throws unless the manifest is in the one format this app reads. */
function checkVersion(json: Record<string, unknown>): void {
  // A missing version is 1: early manifests left it out.
  const version = json.songbook === undefined ? SONGBOOK_VERSION : json.songbook
  if (version === SONGBOOK_VERSION) return
  const newer = Number.isInteger(version) && (version as number) > SONGBOOK_VERSION
  throw new Error(
    newer
      ? `songbook format ${version} is newer than this app understands (format ${SONGBOOK_VERSION}); update the app`
      : `not a songbook: unknown format ${JSON.stringify(version)}`,
  )
}

/** What parsing one song needs to know about the book it is in. */
interface SongContext {
  /** 0-based position in the manifest's list; errors name it 1-based. */
  index: number
  /** The book's URL, which the entry records as its book. */
  book: string
  /** Base for relative song URLs. */
  resolveFrom: URL
  /** Keeps ids distinct within the book. */
  uniqueId: (base: string) => string
}

/** A song's `url`, resolved and checked to be http(s). */
function songUrl(song: Record<string, unknown>, { index, resolveFrom }: SongContext): URL {
  const where = `song ${index + 1}`
  const rawUrl = optionalString(song.url)
  if (!rawUrl) throw new Error(`${where}: missing "url"`)

  let url: URL
  try {
    // A bare "%" is no escape: the parser keeps it verbatim, and every decode
    // of the pathname afterwards — the file name, a zip entry — then throws
    // "URI malformed" and aborts the whole book. Escape a stray "%" before
    // parsing so the pathname stays valid encoding; real escapes are left
    // untouched, and the entry names decode back to what was written.
    url = new URL(rawUrl.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'), resolveFrom)
  } catch {
    throw new Error(`${where}: invalid url "${rawUrl}"`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${where}: only http(s) urls are supported`)
  }
  return url
}

/** One manifest song as a sidebar entry. */
function parseSong(song: unknown, context: SongContext): TabEntry {
  const n = context.index + 1
  if (!isRecord(song)) throw new Error(`song ${n}: expected an object`)
  const url = songUrl(song, context)
  let stem: string
  try {
    stem = fileStem(url)
  } catch {
    // fileStem decodes the last path segment, and the decoder refuses an
    // escape it cannot spell (one that is not valid UTF-8): name the song
    // like every other bad one instead of aborting the book opaquely.
    throw new Error(`song ${n}: malformed percent escape in "${url.pathname}"`)
  }

  return {
    book: context.book,
    id: context.uniqueId(slugify(optionalString(song.id) ?? stem) || `song-${n}`),
    title: optionalString(song.title) ?? (stem || `Song ${n}`),
    artist: optionalString(song.artist) ?? '',
    ext: fileExt(url),
    file: url.href,
  }
}

/**
 * Validate a parsed manifest and turn its songs into sidebar entries. Song
 * URLs resolve against `resolveFrom`, which is the book URL except inside a .sbk.
 */
export function parseSongbook(json: unknown, bookUrl: URL, resolveFrom = bookUrl): Songbook {
  if (!isRecord(json)) throw new Error('not a songbook: expected a JSON object')
  checkVersion(json)
  if (!Array.isArray(json.songs)) throw new Error('not a songbook: missing a "songs" list')

  const uniqueId = idAllocator()
  return {
    url: bookUrl.href,
    name: optionalString(json.name) ?? (bookUrl.hostname || 'Untitled songbook'),
    description: optionalString(json.description),
    tabs: json.songs.map((song, index) =>
      parseSong(song, { index, book: bookUrl.href, resolveFrom, uniqueId }),
    ),
    release: () => {},
  }
}

/** Decodes percent escapes, or null when one is malformed, like "c%zz". */
function safeDecode(name: string): string | null {
  try {
    return decodeURIComponent(name)
  } catch {
    return null
  }
}

/**
 * The zip entries a packed song's href can name, in the order they are looked
 * up. The first is the name the URL parser keeps before the first '?' or '#':
 * the entry every build has looked up, kept first so those books keep loading.
 * The second is the whole name the href carries, for files whose name really
 * holds '#' or '?', which would otherwise end the parsed pathname and miss
 * the entry. An href off the placeholder origin names no entry at all.
 */
function entriesFor(file: string): string[] {
  if (!file.startsWith(`${ZIP_ORIGIN}/`)) return []
  const raw = new URL(file).pathname.slice(1)
  // A name the decoder refuses — a stray "%", or an escape that is not valid
  // UTF-8 — is looked up as written: that is the name a zip holds for it.
  const cut = safeDecode(raw) ?? raw
  const whole = safeDecode(file.slice(ZIP_ORIGIN.length + 1))
  return whole === null ? [cut] : [cut, whole]
}

/** Parse a .sbk and point each packed song at a blob URL holding its bytes. */
function openSbk(bytes: Uint8Array, bookUrl: URL): Songbook {
  const { manifest, root, read } = unpackSongbook(bytes)
  const at = (folder: string) => new URL(folder, `${ZIP_ORIGIN}/`)
  // The folder is a name, not a URL: escape '#', '?' and '%' so they stay in the path.
  const book = parseSongbook(manifest, bookUrl, at(root.replace(/[#?%]/g, encodeURIComponent)))
  // Books that resolved the folder as a URL (a "%41" read as "A") keep loading,
  // so those names are looked up first.
  const asUrl = parseSongbook(manifest, bookUrl, at(root))
  const names = book.tabs.map((tab, i) => [
    ...new Set([...entriesFor(asUrl.tabs[i]?.file ?? ''), ...entriesFor(tab.file)]),
  ])

  const wanted = new Set(names.flat())
  const files = read(wanted)

  const blobUrls: string[] = []
  for (const [i, tab] of book.tabs.entries()) {
    const candidates = names[i] ?? []
    if (candidates.length === 0) continue
    const entry = candidates.find((name) => files[name])
    if (!entry) throw new Error(`"${tab.title}": ${candidates[0]} is not in the songbook file`)
    tab.file = URL.createObjectURL(new Blob([files[entry] as Uint8Array<ArrayBuffer>]))
    blobUrls.push(tab.file)
  }
  book.release = () => blobUrls.forEach((u) => URL.revokeObjectURL(u))
  return book
}

export async function fetchSongbook(url: string): Promise<Songbook> {
  let absolute: URL
  try {
    absolute = new URL(absoluteBookUrl(url))
  } catch {
    throw new Error(`"${url}" is not a valid URL`)
  }

  if (isLocalBook(absolute.href)) {
    return openSbk(new Uint8Array(await readLocalSongbook(absolute.href)), absolute)
  }

  let response: Response
  try {
    response = await fetch(absolute.href)
  } catch {
    // fetch rejects with an opaque TypeError for CORS and network failures.
    throw new Error(`could not reach ${absolute} (offline, or the host does not allow CORS)`)
  }
  if (!response.ok) throw new Error(`${absolute}: ${response.status} ${response.statusText}`)

  // Sniff rather than trust the extension or Content-Type: hosts get both wrong.
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (isZip(bytes)) return openSbk(bytes, absolute)

  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error(`${absolute} is neither a songbook JSON nor a .sbk file`)
  }
  return parseSongbook(json, absolute)
}
