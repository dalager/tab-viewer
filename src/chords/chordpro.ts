/**
 * Reads ChordPro (https://www.chordpro.org): lyrics with the chords in square
 * brackets in front of the syllable they fall on, and directives in braces.
 *
 *   {title: Swing Low}
 *   {start_of_chorus}
 *   Swing [D]low, sweet [G]chari[D]ot
 *   {end_of_chorus}
 *
 * Covers what a song needs to be read and played from: chords, notes among
 * them, sections, comments and the metadata in ChordSheet. Any other directive
 * is skipped. Everything here is text; nothing in a song is markup.
 */

export interface Chord {
  name: string
  /** A remark in a chord's place, written [*x2], rather than a chord. */
  isNote: boolean
}

/** A piece of a word and the chord that falls on its start, if any. */
export interface Segment {
  chord: Chord | null
  /** Empty when the chord is played without a syllable of its own. */
  text: string
}

/** What a line may not break inside: the segments up to the next space. */
export type Word = Segment[]

export type SheetLine =
  | { type: 'lyrics'; words: Word[] }
  | { type: 'comment'; text: string }
  /** Tablature or a chord grid: shown as typed, where every column counts. */
  | { type: 'verbatim'; text: string }
  | { type: 'blank' }

export interface SheetSection {
  /** The name in start_of_<kind>, or null for lines outside any section. */
  kind: string | null
  label: string | null
  lines: SheetLine[]
}

/** What the song says about itself; empty where it says nothing. */
export interface SheetMetadata {
  title: string
  subtitle: string
  artist: string
  key: string
  capo: string
  tempo: string
}

export interface ChordSheet extends SheetMetadata {
  sections: SheetSection[]
}

interface Directive {
  name: string
  value: string
}

/** A song being read: what it holds so far, and where the next line goes. */
interface Draft {
  sheet: ChordSheet
  open: SheetSection | null
  /** The last chorus, for {chorus} to repeat. */
  chorus: SheetSection | null
}

const ALIASES = new Map([
  ['t', 'title'],
  ['st', 'subtitle'],
  ['c', 'comment'],
  ['ci', 'comment'],
  ['cb', 'comment'],
  ['comment_italic', 'comment'],
  ['comment_box', 'comment'],
  ['highlight', 'comment'],
  ['soc', 'start_of_chorus'],
  ['eoc', 'end_of_chorus'],
  ['sov', 'start_of_verse'],
  ['eov', 'end_of_verse'],
  ['sob', 'start_of_bridge'],
  ['eob', 'end_of_bridge'],
  ['sot', 'start_of_tab'],
  ['eot', 'end_of_tab'],
  ['sog', 'start_of_grid'],
  ['eog', 'end_of_grid'],
])

/** Sections whose lines are laid out by their columns, and need no heading. */
const VERBATIM = new Set(['tab', 'grid', 'textblock'])

/** Sections holding another notation's source, which this app cannot draw. */
const FOREIGN = new Set(['abc', 'ly', 'svg'])

const START = 'start_of_'
const END = 'end_of_'

/** A line that is a directive as a whole: {name}, {name: value} or {name value}. */
function parseDirective(line: string): Directive | null {
  const match = /^\s*\{\s*([^\s:}]+)[\s:]*(.*)\}\s*$/.exec(line)
  if (!match) return null
  const name = match[1].toLowerCase()
  return { name: ALIASES.get(name) ?? name, value: match[2].trim() }
}

/** A chord as written between the brackets, or null for empty ones. */
function toChord(written: string): Chord | null {
  const isNote = written.startsWith('*')
  const name = (isNote ? written.slice(1) : written).trim()
  return name ? { name, isNote } : null
}

/** Adds the text that follows a chord, starting a new word at every space. */
function addText(words: Word[], chord: Chord | null, text: string): void {
  text.split(/\s+/).forEach((piece, i) => {
    if (i > 0) words.push([])
    const own = i === 0 ? chord : null
    if (own || piece) words[words.length - 1].push({ chord: own, text: piece })
  })
}

/** A lyric line as words, each split where a chord falls inside it. */
export function parseLyrics(line: string): Word[] {
  // Splitting on a capture leaves text at the even places, chords at the odd.
  const parts = line.split(/\[([^[\]]*)\]/)
  const words: Word[] = [[]]
  addText(words, null, parts[0])
  for (let i = 1; i < parts.length; i += 2) addText(words, toChord(parts[i]), parts[i + 1])
  return words.filter((word) => word.length > 0)
}

/** A section's label: {start_of_verse: Verse 1} or {start_of_verse: label="Verse 1"}. */
function labelIn(value: string): string {
  const attribute = /\blabel\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(value)
  const label = attribute ? (attribute[1] ?? attribute[2]) : value
  // A written-out \n asks for a label over two lines.
  return label.replaceAll('\\n', ' ').trim()
}

/** What a section without a label is called: "Pre chorus" for pre_chorus. */
function nameOf(kind: string): string | null {
  if (VERBATIM.has(kind)) return null
  const words = kind.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function closeSection(draft: Draft): void {
  const lines = draft.open?.lines ?? []
  while (lines.at(-1)?.type === 'blank') lines.pop()
  draft.open = null
}

function openSection(draft: Draft, kind: string | null, label: string | null): SheetSection {
  closeSection(draft)
  const section: SheetSection = { kind, label, lines: [] }
  draft.open = section
  return section
}

/** The section the next line belongs to: the open one, or a new one without a name. */
function currentSection(draft: Draft): SheetSection {
  if (draft.open) return draft.open
  const section = openSection(draft, null, null)
  draft.sheet.sections.push(section)
  return section
}

function startSection(draft: Draft, kind: string, value: string): void {
  const section = openSection(draft, kind, labelIn(value) || nameOf(kind))
  if (kind === 'chorus') draft.chorus = section
  // Left out of the song, a foreign section still takes in its own lines.
  if (!FOREIGN.has(kind)) draft.sheet.sections.push(section)
}

/** {chorus}: the chorus comes again, so it is written out again. */
function repeatChorus(draft: Draft, value: string): void {
  closeSection(draft)
  const { lines, label } = draft.chorus ?? { lines: [], label: nameOf('chorus') }
  draft.sheet.sections.push({ kind: 'chorus', label: labelIn(value) || label, lines })
}

/** {meta: key C} says the same as {key: C}. */
function applyMeta(draft: Draft, value: string): void {
  const [, name, rest] = /^(\S+)\s*(.*)$/.exec(value) ?? []
  if (name) METADATA.get(name.toLowerCase())?.(draft, rest)
}

/** Keeps the first value given: a later {key} is a change of key within the song. */
function keepFirst(field: keyof SheetMetadata) {
  return ({ sheet }: Draft, value: string) => {
    sheet[field] ||= value
  }
}

const METADATA = new Map<string, (draft: Draft, value: string) => void>([
  ['title', keepFirst('title')],
  ['subtitle', keepFirst('subtitle')],
  ['key', keepFirst('key')],
  ['capo', keepFirst('capo')],
  ['tempo', keepFirst('tempo')],
  // A song may name several artists, each in a directive of its own.
  ['artist', ({ sheet }, value) => {
    sheet.artist = [sheet.artist, value].filter(Boolean).join(', ')
  }],
])

const DIRECTIVES = new Map<string, (draft: Draft, value: string) => void>([
  ...METADATA,
  ['meta', applyMeta],
  ['chorus', repeatChorus],
  ['comment', (draft, text) => currentSection(draft).lines.push({ type: 'comment', text })],
])

function applyDirective(draft: Draft, { name, value }: Directive): void {
  if (name.startsWith(START)) startSection(draft, name.slice(START.length), value)
  else if (name.startsWith(END)) closeSection(draft)
  else DIRECTIVES.get(name)?.(draft, value)
}

/** An empty line parts one stanza from the next, or is a gap inside a section. */
function addBlank(draft: Draft): void {
  const { open } = draft
  if (!open) return
  if (open.kind === null) closeSection(draft)
  else if (open.lines.length > 0) open.lines.push({ type: 'blank' })
}

function addLine(draft: Draft, line: string): void {
  const { kind, lines } = currentSection(draft)
  if (kind !== null && VERBATIM.has(kind)) lines.push({ type: 'verbatim', text: line })
  else lines.push({ type: 'lyrics', words: parseLyrics(line) })
}

function readLine(draft: Draft, line: string): void {
  // A # opens a remark for whoever edits the file.
  if (line.startsWith('#')) return
  const directive = parseDirective(line)
  if (directive) applyDirective(draft, directive)
  else if (line.trim() === '') addBlank(draft)
  else addLine(draft, line)
}

export function parseChordPro(text: string): ChordSheet {
  const sheet: ChordSheet = {
    title: '',
    subtitle: '',
    artist: '',
    key: '',
    capo: '',
    tempo: '',
    sections: [],
  }
  const draft: Draft = { sheet, open: null, chorus: null }
  for (const line of text.split(/\r\n|\r|\n/)) readLine(draft, line.trimEnd())
  closeSection(draft)
  return sheet
}
