// @vitest-environment jsdom
// Listing a book's songs with chords apart from its scores: the order, and the
// headings the sidebar puts over them.

import fs from 'node:fs'
import path from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { unzipSync } from 'fflate'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { TabSidebar } from '@/components/TabSidebar'
import { IMPORTED_BOOK } from '@/lib/pieces'
import { inSections, mixedBooks } from '@/lib/sections'
import type { TabEntry } from '@/types'

const BOOK = 'https://site.example/book.sbk'

const piece = (title: string, ext: string, book = BOOK): TabEntry => ({
  book,
  id: title.toLowerCase(),
  title,
  artist: '',
  ext,
  file: `https://site.example/${title}.${ext}`,
})

const MIXED = [piece('Air', 'gp5'), piece('Blues', 'cho'), piece('Cello', 'gp'), piece('Duet', 'crd')]
const titles = (tabs: TabEntry[]) => tabs.map((t) => t.title)

beforeAll(() => {
  // Radix's scroll area measures itself, which jsdom has no way to do.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})
afterEach(cleanup)

describe('inSections', () => {
  it('lists songs before pieces, each in the order of the book', () => {
    expect(titles(inSections(MIXED))).toEqual(['Blues', 'Duet', 'Air', 'Cello'])
  })

  it('keeps the books apart, in the order given', () => {
    const imports = [piece('Own tab', 'gp5', IMPORTED_BOOK), piece('Own song', 'cho', IMPORTED_BOOK)]
    expect(titles(inSections([...imports, ...MIXED]))).toEqual([
      'Own song', 'Own tab', 'Blues', 'Duet', 'Air', 'Cello',
    ])
  })
})

describe('mixedBooks', () => {
  it('names the books that hold both kinds', () => {
    expect(mixedBooks([...MIXED, piece('Own tab', 'gp5', IMPORTED_BOOK)])).toEqual(new Set([BOOK]))
    expect(mixedBooks([piece('Air', 'gp5')]).size).toBe(0)
    expect(mixedBooks([piece('Blues', 'cho')]).size).toBe(0)
  })
})

describe('the sidebar', () => {
  /** The list's headings and rows, top to bottom. */
  function listFor(tabs: TabEntry[], starred: string[] = []) {
    render(
      <TabSidebar
        tabs={inSections(tabs)}
        bookNames={{ [BOOK]: 'My book' }}
        selectedKey={null}
        onSelect={() => {}}
        favorites={{ isFavorite: (t) => starred.includes(t.id), toggleFavorite: () => {} }}
        onRemove={() => {}}
        onExport={() => {}}
      />,
    )
    return shownRows()
  }

  const shownRows = () =>
    [...screen.getByRole('complementary').querySelectorAll('h3, h4, li > button[title]:first-child')].map(
      (el) => (el.tagName === 'BUTTON' ? el.textContent : `# ${el.textContent}`),
    )

  it('heads the songs and the pieces of a book that holds both', () => {
    expect(listFor(MIXED)).toEqual(['# Songs', 'Blues', 'Duet', '# Pieces', 'Air', 'Cello'])
  })

  it('leaves a book of one kind without headings', () => {
    expect(listFor([piece('Air', 'gp5'), piece('Cello', 'gp')])).toEqual(['Air', 'Cello'])
  })

  it('puts them under the name of the book when there are other sections', () => {
    expect(listFor([piece('Own tab', 'gp5', IMPORTED_BOOK), ...MIXED], ['air'])).toEqual([
      '# Starred', 'Air',
      '# Imported', 'Own tab',
      '# My book', '# Songs', 'Blues', 'Duet', '# Pieces', 'Air', 'Cello',
    ])
  })

  it('keeps the heading when the filter leaves only one kind', () => {
    listFor(MIXED)
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter pieces' }), { target: { value: 'cel' } })
    expect(shownRows()).toEqual(['# Pieces', 'Cello'])
  })
})

describe('the bundled book', () => {
  it('holds the sample songs as they are in tests/songs/', () => {
    const packed = unzipSync(
      new Uint8Array(fs.readFileSync(path.resolve(import.meta.dirname, '../songbooks/bach-for-guitar.sbk'))),
    )
    const dir = path.resolve(import.meta.dirname, 'songs')
    for (const name of fs.readdirSync(dir)) {
      const text = new TextDecoder().decode(packed[`songs/${name}`])
      expect(text, name).toBe(fs.readFileSync(path.join(dir, name), 'utf8'))
    }
  })
})
