// @vitest-environment jsdom
// Opening a piece starts it at the beginning of the scroll axis (issue #18):
// scrollTop in Page layout, scrollLeft in Horizontal layout, so a pan from
// the previous piece does not carry over into the new one. This runs the whole
// app; only alphaTab's player, the network and the scroll container's lack of
// layout are stand-ins.

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'

/** How many files the player was given. */
const player = vi.hoisted(() => ({ loads: 0 }))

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
    settings = { display: {}, importer: {} }
    updateSettings() {}
    render() {}
    load() {
      player.loads += 1
    }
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

/**
 * Gives the score's scroll container browser-like scrolling, which jsdom
 * lacks: fixed metrics and positions that scrollTo/scrollBy move.
 */
function fakeScrolling(viewport: HTMLElement): HTMLElement {
  const metrics = { clientWidth: 800, clientHeight: 600, scrollWidth: 6000, scrollHeight: 4000 }
  Object.entries(metrics).forEach(([key, value]) => {
    Object.defineProperty(viewport, key, { value })
  })
  const pos = { top: 0, left: 0 }
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))
  // The app only scrolls with options objects; the number form is typed for the
  // DOM signature's sake.
  const asOptions = (options?: ScrollToOptions | number): ScrollToOptions =>
    typeof options === 'number' ? { top: options } : options ?? {}
  Object.defineProperty(viewport, 'scrollTop', {
    get: () => pos.top,
    set: (value: number) => {
      pos.top = clamp(value, metrics.scrollHeight - metrics.clientHeight)
    },
  })
  Object.defineProperty(viewport, 'scrollLeft', {
    get: () => pos.left,
    set: (value: number) => {
      pos.left = clamp(value, metrics.scrollWidth - metrics.clientWidth)
    },
  })
  viewport.scrollTo = (options?: ScrollToOptions | number) => {
    const o = asOptions(options)
    if (o.top != null) viewport.scrollTop = o.top
    if (o.left != null) viewport.scrollLeft = o.left
  }
  viewport.scrollBy = (options?: ScrollToOptions | number) => {
    const o = asOptions(options)
    if (o.top != null) viewport.scrollTop += o.top
    if (o.left != null) viewport.scrollLeft += o.left
  }
  return viewport
}

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  player.loads = 0
  vi.stubGlobal('fetch', async (url: string | URL) => {
    const { pathname } = new URL(url, window.location.href)
    if (pathname.endsWith('.sbk')) return Response.json(BOOK)
    return new Response(new Uint8Array(4))
  })
  // What jsdom lacks. The window is wide, so the list is beside the score.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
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

const row = (title: string) => screen.findByRole('button', { name: title })

describe('opening a piece resets the scroll position (#18)', () => {
  it('starts a piece at the left edge in Horizontal layout', async () => {
    render(<App />)
    await waitFor(() => expect(player.loads).toBe(1))
    const viewport = fakeScrolling(document.querySelector('.at-viewport') as HTMLElement)

    // Page right through the first piece: two full pages sideways.
    fireEvent.keyDown(window, { key: 'l' })
    fireEvent.keyDown(window, { key: 'PageDown' })
    fireEvent.keyDown(window, { key: 'PageDown' })
    expect(viewport.scrollLeft).toBe(1472)

    // Select another piece, the way a sidebar click does.
    fireEvent.click(await row('Two'))
    await waitFor(() => expect(player.loads).toBe(2))

    expect(viewport.scrollLeft).toBe(0)
    expect(viewport.scrollTop).toBe(0)
  })

  it('starts a piece at the top in Page layout', async () => {
    render(<App />)
    await waitFor(() => expect(player.loads).toBe(1))
    const viewport = fakeScrolling(document.querySelector('.at-viewport') as HTMLElement)
    viewport.scrollTop = 500

    fireEvent.click(await row('Two'))
    await waitFor(() => expect(player.loads).toBe(2))

    expect(viewport.scrollTop).toBe(0)
    expect(viewport.scrollLeft).toBe(0)
  })
})