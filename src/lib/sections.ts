/**
 * How pieces are listed: by book, and within a book the songs with chords
 * first and then the scores, called "Songs" and "Pieces". Both keep the order
 * their book gives them.
 */

import { isChordSheet } from '@/chords/files'
import type { TabEntry } from '@/types'

/** What a piece is listed under within its book. */
export function kindHeading(piece: { ext: string }): string {
  return isChordSheet(piece) ? 'Songs' : 'Pieces'
}

/** The pieces in the order they are listed; books come in the order given. */
export function inSections(tabs: TabEntry[]): TabEntry[] {
  const books = [...new Set(tabs.map((t) => t.book))]
  return books.flatMap((book) => {
    const own = tabs.filter((t) => t.book === book)
    return [...own.filter(isChordSheet), ...own.filter((t) => !isChordSheet(t))]
  })
}

/** The books that hold both songs and scores, which is when telling them apart helps. */
export function mixedBooks(tabs: TabEntry[]): Set<string> {
  const withSongs = new Set(tabs.filter(isChordSheet).map((t) => t.book))
  return new Set(tabs.filter((t) => !isChordSheet(t) && withSongs.has(t.book)).map((t) => t.book))
}
