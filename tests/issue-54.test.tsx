// @vitest-environment jsdom
// Issue #54 guard: on a phone-width viewport, picking a piece from the command
// palette must bring the overlay piece-list drawer down, just like picking from
// the sidebar itself does; otherwise the drawer keeps covering the new score.
// This runs the whole app; only alphaTab's engine and the network are stand-ins.

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'

vi.mock('@coderline/alphatab', async (importOriginal) => {
  const event = () => ({ on: () => {}, off: () => {} })
  class AlphaTabApi {
    scoreLoaded = event()
    renderFinished = event()
    postRenderFinished = event()
    error = event()
    playerReady = event()
    playerStateChanged = event()
    playerPositionChanged = event()
    playedBeatChanged = event()
    beatMouseDown = event()
    playbackRangeChanged = event()
    settings = { display: {} }
    updateSettings() {}
    render() {}
    load() {}
    destroy() {}
  }
  return { ...(await importOriginal<object>()), AlphaTabApi }
})

const BOOK = {
  songbook: 1,
  name: 'Demo',
  songs: [
    { url: '/tabs/one.gp5', title: 'One' },
    { url: '/tabs/two.gp5', title: 'Two' },
  ],
}

/** How often each piece file was fetched. */
let fetches: Record<string, number>

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  fetches = {}
  vi.stubGlobal('fetch', async (url: string | URL) => {
    const { pathname } = new URL(url, window.location.href)
    if (pathname.endsWith('.sbk')) return Response.json(BOOK)
    fetches[pathname] = (fetches[pathname] ?? 0) + 1
    return new Response(new Uint8Array(4))
  })
  // Phone width: every media query misses, so the piece list opens as an
  // overlay drawer over the score, starting closed.
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }))
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.stubGlobal('ResizeObserver', Observer)
  Element.prototype.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('picking from the command palette (#54)', () => {
  it('closes the piece-list drawer, revealing the newly picked piece', async () => {
    render(<App />)
    // The bundled book's first piece opens on its own, so a palette pick of a
    // different piece is a real switch.
    await waitFor(() => expect(fetches['/tabs/one.gp5']).toBe(1))

    // Open the drawer over the score with the documented 'b' gesture, then the
    // palette over the drawer with '/'.
    fireEvent.keyDown(window, { key: 'b' })
    fireEvent.keyDown(window, { key: '/' })
    const option = await screen.findByRole('option', { name: /^Two/ })

    // Pick "Two": the selection moves and the palette goes away.
    fireEvent.click(option)
    await waitFor(() => expect(fetches['/tabs/two.gp5']).toBe(1))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // The drawer must have come down with the pick: while it is open, the
    // backdrop and the toolbar toggle both read "Hide list"; once it closes,
    // neither exists and the toggle reads "Show list" again.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hide list' })).toBeNull(),
    )
    expect(screen.getByRole('button', { name: 'Show list' })).toBeDefined()
  })
})