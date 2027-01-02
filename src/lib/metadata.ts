import { isChordSheet, readChordSheet } from '@/chords/files'
import { readScoreMetadata } from '@/score/metadata'

/**
 * The title and artist a file carries, blank where it has none. Throws if the
 * file cannot be read, so it doubles as validation of an import.
 */
export function readMetadata(file: { ext: string; bytes: ArrayBuffer }): { title: string; artist: string } {
  if (!isChordSheet(file)) return readScoreMetadata(file.bytes)
  const { title, artist } = readChordSheet(new Uint8Array(file.bytes))
  return { title, artist }
}
