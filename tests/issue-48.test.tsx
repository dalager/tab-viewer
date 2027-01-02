// @vitest-environment jsdom
// Issue #48: after a successful "Copy link", the button shows the Check icon
// and the accessible name "Link copied" for 1.5 s; its tooltip must track
// that state instead of still telling the reader to copy.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toolbar, type ToolbarProps } from '@/components/Toolbar'
import { useCopyLink } from '@/hooks/useCopyLink'

afterEach(cleanup)

const noop = () => {}

/** Everything about the Toolbar the copy-link behaviour does not depend on. */
const inertProps = {
  tab: null,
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
  bookName: null,
  bookDescription: null,
  onOpenSongbooks: noop,
} satisfies Partial<ToolbarProps>

/** The Toolbar wired the way App.tsx wires it: the real hook drives the state. */
function Harness() {
  const link = useCopyLink({ book: 'https://example.com/songbooks/main', id: 'piece-1' }, () => 3)
  return (
    <Toolbar
      {...inertProps}
      linkCopied={link.copied}
      linkBlocked={null}
      onCopyLink={() => void link.copy()}
    />
  )
}

describe('copy-link feedback (#48)', () => {
  it('moves the tooltip off the copy instruction once the copy succeeded', async () => {
    // A clipboard that grants permission: the copy succeeds.
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => {}) },
    })

    render(<Harness />)
    const button = screen.getByLabelText('Copy link')
    expect(button.getAttribute('title')).toBe('Copy link to this bar (c)')

    fireEvent.click(button)
    // The success feedback arrives once the clipboard write has resolved.
    const done = await screen.findByLabelText('Link copied')

    expect(done.getAttribute('title')).not.toBe('Copy link to this bar (c)')
  })
})