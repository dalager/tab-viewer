// Issue #11 guard: parseSongbook hands ids to pieces, and those ids become
// pieceKeys (book#id) — the React keys, and what selection and favourites
// name. Two tabs sharing one id means one silently controls the other. The
// allocator must give every tab its own id however the bases arrive: an
// explicit id equal to a suffix it generated for a repeated base, or a base
// arriving after its own suffix was taken, must not come out twice. Repeated
// bases still number in order: "air", "air-2", "air-3".

import { describe, expect, it } from 'vitest'
import { parseSongbook } from '@/lib/songbook'
import { pieceKey } from '@/lib/pieces'
import type { TabEntry } from '@/types'

const BOOK = new URL('https://tabs.example/books/demo/songbook.json')

/** One tab per given id, parsed the way a manifest parses. */
function tabsForIds(ids: string[]): TabEntry[] {
  return parseSongbook({ songs: ids.map((id) => ({ url: 'tabs/a.gp5', id })) }, BOOK).tabs
}

describe('explicit song ids that collide (#11)', () => {
  it('gives an explicit id that repeats a generated suffix an id of its own', () => {
    const tabs = tabsForIds(['air', 'air', 'air-2'])

    // The second "air" becomes "air-2"; the explicit "air-2" is no longer
    // free, so it steps aside instead of taking the id back.
    expect(tabs.map((tab) => tab.id)).toEqual(['air', 'air-2', 'air-2-2'])
  })

  it('gives a base asked for after its own suffix arrived an id of its own', () => {
    const tabs = tabsForIds(['a', 'a-2', 'a'])

    expect(tabs.map((tab) => tab.id)).toEqual(['a', 'a-2', 'a-3'])
  })

  it('leaves every pieceKey distinct, so no two tabs share selection or favourites', () => {
    const tabs = tabsForIds(['air', 'air', 'air-2'])
    const keys = tabs.map((tab) => pieceKey(tab))

    expect(new Set(keys).size).toBe(keys.length)
  })

  it('still numbers repeated bases in order', () => {
    expect(tabsForIds(['air', 'air', 'air']).map((tab) => tab.id)).toEqual([
      'air',
      'air-2',
      'air-3',
    ])
  })
})