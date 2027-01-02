import { Fragment, type RefObject } from 'react'
import type { ChordSheet, Segment, SheetLine, SheetSection, Word } from '@/chords/chordpro'
import { cn } from '@/lib/utils'

export interface OpenSong {
  /** Names the piece, for a view of its own (see ScoreView). */
  id: string
  /** Null until the song has loaded. */
  sheet: ChordSheet | null
  /** Shown when the song does not name itself. */
  fallbackTitle: string
  scale: number
}

interface ChordSheetViewProps extends OpenSong {
  /** The scroll container, for paging. */
  viewportRef: RefObject<HTMLDivElement | null>
}

/** Which of its two rows a lyric line needs: chords alone leave no gap for words, and the reverse. */
interface Rows {
  chords: boolean
  text: boolean
}

function rowsOf(words: Word[]): Rows {
  const segments = words.flat()
  return {
    chords: segments.some((s) => s.chord !== null),
    text: segments.some((s) => s.text !== ''),
  }
}

/** A chord above its syllable. An empty half keeps its height, so the line stays level. */
function SegmentView({ segment: { chord, text }, rows }: { segment: Segment; rows: Rows }) {
  return (
    <span className="inline-flex flex-col">
      {rows.chords && (
        <span
          data-chord={chord && !chord.isNote ? chord.name : undefined}
          className={cn(
            'min-h-[1.3em] pr-[0.35em] text-[0.85em] leading-[1.3]',
            chord?.isNote ? 'text-neutral-500 italic' : 'font-semibold text-sky-800',
          )}
        >
          {chord?.name}
        </span>
      )}
      {rows.text && <span className="min-h-[1.4em] leading-[1.4]">{text}</span>}
    </span>
  )
}

/**
 * Words may wrap between them but not inside, which keeps a chord with its
 * syllable. They line up by their bottom edge, where the lyrics are: by the
 * baseline, a word would be placed by its chord, if it has one. The space on
 * top sets a row of chords apart from the line above it, wrapped lines included.
 */
function LyricsLine({ words }: { words: Word[] }) {
  const rows = rowsOf(words)
  return words.map((word, i) => (
    <Fragment key={i}>
      <span className={cn('inline-flex align-bottom whitespace-nowrap', rows.chords && 'pt-[0.45em]')}>
        {word.map((segment, j) => (
          <SegmentView key={j} segment={segment} rows={rows} />
        ))}
      </span>{' '}
    </Fragment>
  ))
}

function LineView({ line }: { line: SheetLine }) {
  switch (line.type) {
    case 'lyrics':
      return <LyricsLine words={line.words} />
    case 'comment':
      return <em className="text-[0.9em] text-neutral-500">{line.text}</em>
    case 'verbatim':
      return <pre className="font-mono text-[0.85em] leading-[1.3]">{line.text}</pre>
    case 'blank':
      return <br />
  }
}

/** data-fold marks where a page may start: a section's heading goes with its first line. */
function SectionView({ section: { kind, label, lines } }: { section: SheetSection }) {
  return (
    <section
      data-fold
      className={cn('mt-[1.4em]', kind === 'chorus' && 'border-l-2 border-neutral-300 pl-[0.9em]')}
    >
      {label && (
        <h3 className="mb-[0.2em] text-[0.75em] font-semibold tracking-wide text-neutral-500 uppercase">
          {label}
        </h3>
      )}
      {lines.map((line, i) => (
        <div key={i} data-fold={i > 0 ? '' : undefined}>
          <LineView line={line} />
        </div>
      ))}
    </section>
  )
}

/** "Key G · Capo 2 · 112 bpm", as far as the song says. */
function factsOf({ key, capo, tempo }: ChordSheet): string {
  return [key && `Key ${key}`, capo && `Capo ${capo}`, tempo && `${tempo} bpm`]
    .filter(Boolean)
    .join(' · ')
}

function SheetHeader({ sheet, fallbackTitle }: Pick<OpenSong, 'fallbackTitle'> & { sheet: ChordSheet }) {
  const facts = factsOf(sheet)
  return (
    <header>
      <h2 className="text-[1.5em] leading-tight font-semibold">{sheet.title || fallbackTitle}</h2>
      {sheet.subtitle && <p className="text-neutral-600">{sheet.subtitle}</p>}
      {sheet.artist && <p className="text-neutral-600">{sheet.artist}</p>}
      {facts && <p className="mt-[0.3em] text-[0.85em] text-neutral-500">{facts}</p>}
    </header>
  )
}

/**
 * A song as lyrics with the chords above them. Everything is sized in em, so
 * zooming is one font size. It covers the score, which stays in place behind.
 */
export function ChordSheetView({ viewportRef, sheet, fallbackTitle, scale }: ChordSheetViewProps) {
  return (
    <div
      ref={viewportRef}
      tabIndex={-1}
      data-testid="chord-sheet"
      className="absolute inset-0 overflow-auto bg-white"
    >
      {sheet && (
        <article
          className="mx-auto max-w-[44em] px-4 pt-6 pb-24 text-neutral-900 sm:px-8"
          style={{ fontSize: `${scale * 1.125}rem` }}
        >
          <SheetHeader sheet={sheet} fallbackTitle={fallbackTitle} />
          {sheet.sections.map((section, i) => (
            <SectionView key={i} section={section} />
          ))}
        </article>
      )}
    </div>
  )
}
