// @vitest-environment jsdom
// Picking the open piece again (issue #17): one that failed to load is tried
// again, and one that loaded is left alone, so that it plays on where it is.
// This runs the whole app, because the retry is a matter of its wiring; only
// alphaTab's player and the network are stand-ins.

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
    settings = { importer: {} }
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

/** How often each piece was fetched, and whether the server has them. */
let fetches: Record<string, number>
let serverUp: boolean

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  fetches = {}
  serverUp = true
  player.loads = 0
  vi.stubGlobal('fetch', async (url: string | URL) => {
    const { pathname } = new URL(url, window.location.href)
    if (pathname.endsWith('.sbk')) return Response.json(BOOK)
    fetches[pathname] = (fetches[pathname] ?? 0) + 1
    return serverUp ? new Response(new Uint8Array(4)) : new Response(null, { status: 503 })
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
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const row = (title: string) => screen.findByRole('button', { name: title })
const message = () => screen.queryByText(/Could not load this piece/)

/** Long enough for a fetch that should not happen to show up. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

describe('picking the open piece again (#17)', () => {
  it('loads a piece that failed again, and clears the message once it loads', async () => {
    serverUp = false
    render(<App />)
    await waitFor(() => expect(message()).not.toBeNull())
    expect(fetches).toEqual({ '/tabs/one.gp5': 1 })

    fireEvent.click(await row('One'))
    await waitFor(() => expect(fetches).toEqual({ '/tabs/one.gp5': 2 }))
    await waitFor(() => expect(message()).not.toBeNull())
    expect(player.loads).toBe(0)

    serverUp = true
    fireEvent.click(await row('One'))
    await waitFor(() => expect(player.loads).toBe(1))
    expect(fetches).toEqual({ '/tabs/one.gp5': 3 })
    expect(message()).toBeNull()
  })

  it('retries from the search palette as well', async () => {
    serverUp = false
    render(<App />)
    await waitFor(() => expect(message()).not.toBeNull())

    serverUp = true
    fireEvent.keyDown(window, { key: '/' })
    fireEvent.click(await screen.findByRole('option', { name: /^One/ }))
    await waitFor(() => expect(player.loads).toBe(1))
    expect(fetches).toEqual({ '/tabs/one.gp5': 2 })
  })

  it('leaves a piece that loaded alone', async () => {
    render(<App />)
    await waitFor(() => expect(player.loads).toBe(1))

    fireEvent.click(await row('One'))
    await settle()
    expect(player.loads).toBe(1)
    expect(fetches).toEqual({ '/tabs/one.gp5': 1 })
  })

  it('loads another piece once, also after a failure', async () => {
    serverUp = false
    render(<App />)
    await waitFor(() => expect(message()).not.toBeNull())

    serverUp = true
    fireEvent.click(await row('Two'))
    await waitFor(() => expect(player.loads).toBe(1))
    await settle()
    expect(fetches).toEqual({ '/tabs/one.gp5': 1, '/tabs/two.gp5': 1 })
  })
})
