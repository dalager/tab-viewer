import type { RefObject } from 'react'
import { ChordSheetView, type OpenSong } from '@/components/ChordSheetView'
import { cn } from '@/lib/utils'

interface ScoreViewProps {
  viewportRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLDivElement | null>
  isLoading: boolean
  error: string | null
  cursorVisible: boolean
  className?: string
  /** The open song with chords, shown instead of the score; null when a score is open. */
  song: OpenSong | null
  songViewportRef: RefObject<HTMLDivElement | null>
}

/**
 * .at-viewport is the scroll container: paging math and (phase 5)
 * player.scrollElement both operate on it. While a song is shown it is
 * made invisible rather than removed: alphaTab needs its width to render.
 */
export function ScoreView({
  viewportRef,
  canvasRef,
  isLoading,
  error,
  cursorVisible,
  className,
  song,
  songViewportRef,
}: ScoreViewProps) {
  return (
    <div
      className={cn('at-wrap relative flex-1 bg-white', className)}
      data-cursor={cursorVisible ? 'on' : 'off'}
    >
      {isLoading && (
        <div className="absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse bg-neutral-900" />
      )}

      {error && (
        <div className="absolute inset-x-0 top-0 z-10 border-b border-red-200 bg-red-50 px-4 py-2 text-sm whitespace-pre-line text-red-800">
          {error}
        </div>
      )}

      <div
        ref={viewportRef}
        className={cn('at-viewport h-full w-full', song && 'invisible')}
        tabIndex={-1}
      >
        <div ref={canvasRef} className="at-canvas" />
      </div>
      {/* Each song is scrolled in an element of its own, so it starts at its top: one
          they shared could still be finishing the smooth scroll of the song before. */}
      {song && <ChordSheetView key={song.id} {...song} viewportRef={songViewportRef} />}
    </div>
  )
}
