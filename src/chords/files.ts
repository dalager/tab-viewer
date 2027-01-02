/** ChordPro files: which files they are, and getting a song out of their bytes. */

import { type ChordSheet, parseChordPro } from '@/chords/chordpro'

/** The endings ChordPro files go by; .cho is the one it recommends. */
export const CHORD_SHEET_EXTENSIONS = ['cho', 'crd', 'chopro', 'chord', 'pro']

/** Whether a piece is lyrics with chords, rather than a score for alphaTab. */
export function isChordSheet(piece: { ext: string } | null): boolean {
  return piece !== null && CHORD_SHEET_EXTENSIONS.includes(piece.ext)
}

/** UTF-8, or Windows-1252 for the older files that are not valid UTF-8. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * Reads a ChordPro file. Almost any text is a song of sorts, so this refuses
 * the two things that reach it by mistake: a file that is not text, and the
 * web page many hosts send, as a success, in place of a missing file.
 */
export function readChordSheet(bytes: Uint8Array): ChordSheet {
  if (bytes.includes(0)) throw new Error('not a text file')
  const text = decodeText(bytes)
  if (/^\s*<(?:!doctype\s+html|html)\b/i.test(text)) throw new Error('a web page, not a song')
  return parseChordPro(text)
}
