// Reading ChordPro: where chords land, which lines are lyrics, and what a
// song's sections come out as. The songs in tests/songs/ are read as a whole.

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type ChordSheet, parseChordPro, parseLyrics, type SheetLine, type Word } from '@/chords/chordpro'
import { isChordSheet, readChordSheet } from '@/chords/files'

const SONGS = path.resolve(import.meta.dirname, 'songs')
const song = (name: string) => readChordSheet(new Uint8Array(fs.readFileSync(path.join(SONGS, `${name}.cho`))))

/** A word as written: chords back in brackets in front of their text. */
const written = (word: Word) =>
  word.map(({ chord, text }) => `${chord ? `[${chord.isNote ? '*' : ''}${chord.name}]` : ''}${text}`).join('')

/** A line as one string, the way the tests below compare them. */
function asText(line: SheetLine): string {
  if (line.type === 'lyrics') return line.words.map(written).join(' ')
  return line.type === 'blank' ? '' : `${line.type}: ${line.text}`
}

const outline = (sheet: ChordSheet) =>
  sheet.sections.map(({ kind, label, lines }) => ({ kind, label, lines: lines.map(asText) }))

describe('parseLyrics', () => {
  it('puts a chord on the text that follows it', () => {
    expect(parseLyrics('Swing [D]low')).toEqual([
      [{ chord: null, text: 'Swing' }],
      [{ chord: { name: 'D', isNote: false }, text: 'low' }],
    ])
  })

  it('keeps a word whole when a chord falls inside it', () => {
    expect(parseLyrics('misa[F]ligned, [C]you').map(written)).toEqual(['misa[F]ligned,', '[C]you'])
  })

  it('gives chords without words a place of their own', () => {
    expect(parseLyrics('[C] [D/F#]  [Am]').map(written)).toEqual(['[C]', '[D/F#]', '[Am]'])
    expect(parseLyrics('say hello [D] [C]').map(written)).toEqual(['say', 'hello', '[D]', '[C]'])
    expect(parseLyrics('[Am][G]now').map(written)).toEqual(['[Am][G]now'])
  })

  it('tells a note from a chord', () => {
    expect(parseLyrics('[*x2]')).toEqual([[{ chord: { name: 'x2', isNote: true }, text: '' }]])
  })

  it('ignores empty brackets and leaves a stray one as text', () => {
    expect(parseLyrics('a [] b[*]').map(written)).toEqual(['a', 'b'])
    expect(parseLyrics('a [ b ] c]').map(written)).toEqual(['a', '[b]', 'c]'])
    expect(parseLyrics('open [C').map(written)).toEqual(['open', '[C'])
  })
})

describe('parseChordPro', () => {
  it('reads the metadata, in long, short and meta form', () => {
    expect(
      parseChordPro('{t:Song}\n{st: Sub}\n{artist: A}\n{meta: artist B}\n{key G}\n{ capo : 2 }\n{Tempo: 90}'),
    ).toEqual({ title: 'Song', subtitle: 'Sub', artist: 'A, B', key: 'G', capo: '2', tempo: '90', sections: [] })
  })

  it('keeps the key the song starts in', () => {
    expect(parseChordPro('{key: G}\n[G]a\n{key: A}\n[A]b').key).toBe('G')
  })

  it('reads sections of any name, with either form of label', () => {
    const sheet = parseChordPro(
      '{start_of_verse: Verse 1}\na\n{end_of_verse}\n{sob}\nb\n{eob}\n{start_of_pre_chorus}\nc\n{end_of_pre_chorus}\n{start_of_intro: label="In\\nall"}\nd\n{end_of_intro}',
    )
    expect(outline(sheet)).toEqual([
      { kind: 'verse', label: 'Verse 1', lines: ['a'] },
      { kind: 'bridge', label: 'Bridge', lines: ['b'] },
      { kind: 'pre_chorus', label: 'Pre chorus', lines: ['c'] },
      { kind: 'intro', label: 'In all', lines: ['d'] },
    ])
  })

  it('takes stanzas from empty lines where there are no sections', () => {
    expect(outline(parseChordPro('\n\na\nb\r\n\r\n\r\nc\n'))).toEqual([
      { kind: null, label: null, lines: ['a', 'b'] },
      { kind: null, label: null, lines: ['c'] },
    ])
  })

  it('keeps an empty line inside a section, but not at its ends', () => {
    expect(outline(parseChordPro('{sov}\n\na\n\nb\n\n{eov}'))[0].lines).toEqual(['a', '', 'b'])
  })

  it('writes the chorus out again at {chorus}', () => {
    const sheet = parseChordPro('{soc: Hook}\n[C]la\n{eoc}\n{chorus}\n{chorus: Last}')
    expect(outline(sheet)).toEqual([
      { kind: 'chorus', label: 'Hook', lines: ['[C]la'] },
      { kind: 'chorus', label: 'Hook', lines: ['[C]la'] },
      { kind: 'chorus', label: 'Last', lines: ['[C]la'] },
    ])
    expect(outline(parseChordPro('{chorus}'))).toEqual([{ kind: 'chorus', label: 'Chorus', lines: [] }])
  })

  it('keeps tablature and grids as typed', () => {
    const sheet = parseChordPro('{sot}\ne|--0--[3]-|\n{eot}\n{sog}\n| Am . | C . |\n{eog}')
    expect(outline(sheet)).toEqual([
      { kind: 'tab', label: null, lines: ['verbatim: e|--0--[3]-|'] },
      { kind: 'grid', label: null, lines: ['verbatim: | Am . | C . |'] },
    ])
  })

  it('leaves out remarks, unknown directives, and notation it cannot draw', () => {
    const sheet = parseChordPro(
      '# a remark\n{x_mood: blue}\n{define: C frets x 3 2 0 1 0}\n{constructor: x}\n{__proto__: x}\n{start_of_abc}\nX:1\nK:C\n{end_of_abc}\nla',
    )
    expect(outline(sheet)).toEqual([{ kind: null, label: null, lines: ['la'] }])
  })

  it('takes a line that only starts like a directive as lyrics', () => {
    expect(outline(parseChordPro('{hey} you\n{unclosed'))[0].lines).toEqual(['{hey} you', '{unclosed'])
  })
})

describe('the sample songs', () => {
  it('reads the sections, chorus repeats and facts of a plain song', () => {
    const sheet = song('handshake-protocol')
    expect(sheet).toMatchObject({ title: 'Handshake Protocol', key: 'G', capo: '2', tempo: '112' })
    expect(sheet.sections.map((s) => s.label)).toEqual([
      'Intro',
      'Verse 1',
      'Pre-Chorus',
      'Chorus',
      'Verse 2',
      'Pre-Chorus',
      'Chorus',
      'Bridge',
      'Last Chorus',
      'Outro',
    ])
    expect(sheet.sections[8].lines).toEqual(sheet.sections[3].lines)
  })

  it('shows text that looks like a tag as written, and skips a custom directive', () => {
    const text = outline(song('drunk-on-tokens')).flatMap((s) => s.lines)
    expect(text).toContain('I [F#7]said <think>just one more</think> and [B7]now the rest is gone')
    expect(text.join('\n')).not.toContain('regrettable')
  })

  it('keeps comments in place inside a section', () => {
    const bridge = outline(song('misaligned')).find((s) => s.kind === 'bridge')
    expect(bridge?.lines[0]).toBe('comment: AI')
    expect(bridge?.lines[3]).toBe('comment: Human')
  })

  it('reads Danish letters in words and labels', () => {
    const sheet = song('slet-mig-fra-din-cache')
    expect(sheet.sections.map((s) => s.label)).toContain('Omkvæd')
    expect(outline(sheet)[2].lines[1]).toBe('[Dm]Kun et lille [Am]vink fra dig i [E]brødriste[E7]rens spejl')
  })
})

describe('readChordSheet', () => {
  const encode = (text: string) => new TextEncoder().encode(text)

  it('reads UTF-8 with or without a byte order mark, and older Windows-1252 files', () => {
    expect(readChordSheet(encode('\uFEFF{title: Kærlig}')).title).toBe('Kærlig')
    expect(readChordSheet(new Uint8Array([...encode('{title: K'), 0xe6, ...encode('rlig}')])).title).toBe('Kærlig')
  })

  it('refuses a binary file, and a web page sent in place of a missing song', () => {
    expect(() => readChordSheet(new Uint8Array([80, 75, 0, 4]))).toThrow('not a text file')
    expect(() => readChordSheet(encode('<!doctype html>\n<html></html>'))).toThrow('a web page, not a song')
  })
})

describe('isChordSheet', () => {
  it('goes by the ending alone', () => {
    expect(isChordSheet({ ext: 'cho' })).toBe(true)
    expect(isChordSheet({ ext: 'gp5' })).toBe(false)
    expect(isChordSheet({ ext: '' })).toBe(false)
    expect(isChordSheet(null)).toBe(false)
  })
})
