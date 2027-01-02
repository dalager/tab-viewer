import type { PieceRef } from '@/lib/pieces'

export interface TabEntry extends PieceRef {
  /** ASCII slug, unique within its songbook (`book`). Also the URL stem. */
  id: string
  title: string
  artist: string
  /** The file's ending, lower case. It tells a song with chords (.cho) from a Guitar Pro score. */
  ext: string
  /** URL of the file: http(s) for hosted songbooks, blob: for .sbk pieces and imports. */
  file: string
}
