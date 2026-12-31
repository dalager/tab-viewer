// @vitest-environment jsdom
// Issue #31 guard: on a phone-width viewport with an empty library, the
// overlay drawer's dimming "Hide list" backdrop must stay reachable — taps
// beside the drawer panel have to close it. EmptyLibrary fills the same area
// as an opaque, later sibling, so it only stays under the backdrop if the
// backdrop stacks strictly higher. This runs the whole app; only alphaTab's
// engine and the network are stand-ins.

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

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(4)))
  // Phone width: every media query misses, so the sidebar drawer runs in
  // overlay mode, over the score, with a backdrop that closes it.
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
  Element.prototype.scrollBy = () => {}
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The z-index a class token like `z-20` or `z-[25]` carries. */
function zIndexOf(classes: string): number {
  for (const token of classes.split(/\s+/)) {
    const m = /^z-(\d+)$|^z-\[(\d+)\]$/.exec(token)
    if (m) return Number(m[1] ?? m[2])
  }
  throw new Error(`no z-index among "${classes}"`)
}

describe('tap-outside dismissal over an empty library (#31)', () => {
  it('keeps the drawer backdrop above EmptyLibrary, and it closes the drawer', async () => {
    render(<App />)
    // The empty-library cover is showing: nothing loaded, nothing imported.
    const heading = await screen.findByRole('heading', { name: 'Load a songbook' })
    const empty = heading.closest('div')?.parentElement
    if (!empty) throw new Error('could not locate the empty-library cover')
    expect(empty.className).toContain('absolute')
    expect(empty.className).toContain('inset-0')
    expect(empty.className).toContain('bg-white')

    // Open the drawer with a documented gesture: the 'b' shortcut.
    fireEvent.keyDown(window, { key: 'b' })

    // The dimming backdrop, as opposed to the toolbar toggle that shares the
    // accessible name while the drawer is open.
    const backdrop = screen
      .getAllByRole('button', { name: 'Hide list' })
      .find((button) => button.className.includes('bg-neutral-900'))
    if (!backdrop) throw new Error('the overlay drawer backdrop did not appear')

    // jsdom has no hit-testing, so reachability is decided by the facts that
    // fix CSS painting order between the two siblings: same parent, both
    // filling it, EmptyLibrary opaque and later in the tree. The backdrop
    // only stays visible under the drawer's finger if it stacks higher.
    expect(backdrop.parentElement).toBe(empty.parentElement)
    expect(backdrop.className).toContain('absolute')
    expect(backdrop.className).toContain('inset-0')
    expect(backdrop.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(zIndexOf(backdrop.className)).toBeGreaterThan(zIndexOf(empty.className))

    // The wiring is intact: hit directly, the backdrop closes the drawer.
    fireEvent.click(backdrop)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hide list' })).toBeNull(),
    )
  })
})