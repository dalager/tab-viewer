import { useEffect, useRef } from 'react'
import { isChordSheet } from '@/chords/files'
import type { OpenSong } from '@/components/ChordSheetView'
import type { UseAlphaTab } from '@/hooks/useAlphaTab'
import { type UseChordSheet, useChordSheet } from '@/hooks/useChordSheet'
import { pieceKey } from '@/lib/pieces'
import type { TabEntry } from '@/types'

const nothing = () => {}

/**
 * What a song with chords has no use for: there is no score to play, to lay
 * out or to count bars in. The controls are hidden for it, and their
 * shortcuts end up here.
 */
const NO_SCORE = {
  tracks: [],
  selection: null,
  isPlaying: false,
  cursorVisible: false,
  cycleLayout: nothing,
  toggleFirstTrackOnly: nothing,
  setSelectedTracks: nothing,
  toggleMute: nothing,
  toggleLooping: nothing,
  clearSelection: nothing,
  toggleMetronome: nothing,
  toggleGuitarOnly: nothing,
  setSpeed: nothing,
  nudgeSpeed: nothing,
  playPause: nothing,
  stop: nothing,
} satisfies Partial<UseAlphaTab>

/** The song as its view needs it, or null when the open piece is a score. */
function songOf(piece: TabEntry | null, { url, sheet, scale }: UseChordSheet): OpenSong | null {
  if (!piece || !isChordSheet(piece)) return null
  const own = url === piece.file ? sheet : null
  return { id: pieceKey(piece), sheet: own, scale, fallbackTitle: piece.title }
}

/**
 * The reader the open piece needs: the score's own, or for a song with chords
 * one that looks the same from outside. The toolbar, the shortcuts and the
 * links work on whichever it is, without telling them apart.
 */
export function useReader(score: UseAlphaTab, piece: TabEntry | null) {
  const songViewportRef = useRef<HTMLDivElement>(null)
  const chordSheet = useChordSheet(songViewportRef)
  const song = songOf(piece, chordSheet)
  const showsSong = song !== null

  // The score stays in place behind the song: silence it, and drop a piece
  // still on its way to it.
  const { close } = score
  useEffect(() => {
    if (showsSong) close()
  }, [showsSong, close])

  const reader: UseAlphaTab = showsSong ? { ...score, ...NO_SCORE, ...chordSheet } : score
  return { reader, song, songViewportRef }
}
