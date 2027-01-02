// @vitest-environment jsdom
// Issue #34 guard: parseSong took the extension with afterLast(url.pathname,
// '.'), and afterLast returns the whole text when the separator is absent. A
// songbook manifest whose song url has no dot — "tabs/air",
// "https://host/play?id=3", "https://host/folder/", all legal uri-references
// per the schema — therefore got its whole pathname as ext ("'/tabs/air'"),
// and the Toolbar printed the uppercased path as the piece's format token
// ("J.S. Bach · /TABS/AIR"), while exportSongbook packed that into zip entry
// names holding a slash or a trailing "/". ext must be a format token or
// nothing, never a URL fragment.

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toolbar, type ToolbarProps } from '@/components/Toolbar'
import { exportSongbook } from '@/lib/exportSongbook'
import { unpackSongbook } from '@/lib/sbk'
import { parseSongbook } from '@/lib/songbook'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const BOOK_URL = new URL('https://books.example.test/songbook.json')

/** The one song of a manifest, parsed the way a hosted book is. */
function song(url: string) {
  const book = parseSongbook(
    { songbook: 1, name: 'Probe book', songs: [{ url, title: 'Air', artist: 'J.S. Bach' }] },
    BOOK_URL,
  )
  return book.tabs[0]
}

const noop = () => {}

/** Everything about the Toolbar the piece's title does not depend on. */
const toolbarExceptTab = {
  hasScore: true,
  tracks: [],
  selectedTracks: new Set<number>(),
  onTracksChange: noop,
  mutedTracks: new Set<number>(),
  onToggleMute: noop,
  looping: false,
  onToggleLooping: noop,
  selection: null,
  onClearSelection: noop,
  scale: 1,
  layout: 'page',
  isFullscreen: false,
  canFullscreen: false,
  sidebarOpen: true,
  isPlayerReady: false,
  isPlaying: false,
  metronome: false,
  speed: 1,
  onSpeedChange: noop,
  guitarOnly: false,
  onToggleGuitarOnly: noop,
  onPlayPause: noop,
  onStop: noop,
  onToggleMetronome: noop,
  onToggleSidebar: noop,
  onCycleLayout: noop,
  onZoom: noop,
  onResetZoom: noop,
  onToggleFullscreen: noop,
  onOpenPalette: noop,
  onOpenHelp: noop,
  onImport: noop,
  bookName: 'Probe book',
  bookDescription: null,
  onOpenSongbooks: noop,
  linkCopied: false,
  linkBlocked: null,
  onCopyLink: noop,
} satisfies Omit<ToolbarProps, 'tab'>

describe('a song url without an extension (#34)', () => {
  it('parses to no format token instead of the url pathname', () => {
    // The issue's manifest: "tabs/air" resolved against the book's own url.
    expect(song('tabs/air').ext).toBe('')
  })

  it('lets a query and a trailing slash stand for no extension', () => {
    expect(song('https://host/play?id=3').ext).toBe('')
    expect(song('https://host/folder/').ext).toBe('')
  })

  it('still takes the extension from a dotted url, lowercased', () => {
    expect(song('tabs/air.gp5').ext).toBe('gp5')
    expect(song('tabs/air.GP4').ext).toBe('gp4')
  })

  it('renders the toolbar subtitle as at most the artist and a token', () => {
    render(<Toolbar {...toolbarExceptTab} tab={song('tabs/air')} />)
    const subtitle = screen.getByRole('heading', { name: 'Air' }).parentElement?.querySelector('p')
    expect(subtitle?.textContent).toBe('J.S. Bach')
  })

  it('exports a dot-less song under a plain file entry, not a path', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Uint8Array([1, 2]))))
    const file = await exportSongbook({
      name: 'Live set',
      description: '',
      tabs: [song('tabs/air')],
      compress: false,
    })
    const { manifest } = unpackSongbook(new Uint8Array(await file.arrayBuffer()))
    const entry = (manifest as { songs: Array<{ url: string }> }).songs[0].url
    // A zip entry name holding a slash nests into folders, and one ending in
    // "/" is read as a directory; neither is the packed file export promises.
    expect(entry.endsWith('/')).toBe(false)
    expect(entry.slice('tabs/'.length).includes('/')).toBe(false)
  })
})