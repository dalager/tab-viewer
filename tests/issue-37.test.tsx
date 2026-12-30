// @vitest-environment jsdom
// Issue #37 guard: a download belongs to the book it was started for. While
// Alpha's book is still packing, picking another book (remembered rows and
// suggestions stay clickable unless a book is loading) releases Alpha, so its
// in-flight piece reads fail. That failure must not be rendered under the
// newly displayed book; it is reported under its own book instead — including
// when the user switches away and back before the failure lands — while a
// download that fails while its own book is still displayed is reported as
// before. These tests drive the real SongbookPicker with the real
// useSongbooks; only fetch is stubbed, holding Alpha's piece reads until the
// test releases them.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SongbookPicker } from '@/components/SongbookDialog'
import type { UseCollections } from '@/hooks/useCollections'
import { useSongbooks } from '@/hooks/useSongbooks'

const ACTIVE_KEY = 'tab-viewer:songbook'
const REMEMBERED_KEY = 'tab-viewer:songbooks'
/** The book left open last session, and the one whose download packs. */
const ALPHA = 'https://books.test/alpha/songbook.json'
/** Remembered and never loaded: the book picked while Alpha packs. */
const BETA = 'https://books.test/beta/songbook.json'

function manifest(name: string, title: string, tab: string): Response {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ songbook: 1, name, songs: [{ url: tab, title }] }),
  )
  return new Response(bytes as Uint8Array<ArrayBuffer>)
}

/** Set while a piece read of Alpha is held; the test releases it, failed. */
let releasePacking: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  releasePacking = undefined
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input)
    if (url === ALPHA) return manifest('Alpha Book', 'Alpha One', 'tabs/a1.gp5')
    if (url === BETA) return manifest('Beta Book', 'Beta One', 'tabs/b1.gp5')
    // A piece of Alpha: the packing stays in flight until the test releases
    // it, the way a released book's reads fail once the book is replaced.
    return new Promise<Response>((resolve) => {
      releasePacking = () => resolve(new Response(null, { status: 503 }))
    })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The session the picker starts from: Alpha open, Beta remembered. */
function seedSession(): void {
  localStorage.setItem(ACTIVE_KEY, ALPHA)
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify([{ url: BETA, name: 'Beta Book' }]))
}

/** The picker wired the way App wires it, with no collections saved. */
function PickerHost() {
  const songbooks = useSongbooks(null)
  const collections: UseCollections = {
    saved: [],
    error: null,
    adding: false,
    add: async () => false,
    remove: () => {},
  }
  return (
    <SongbookPicker
      songbooks={songbooks}
      collections={collections}
      onLoaded={() => {}}
      onOpenFile={() => {}}
    />
  )
}

/** Let the startup effect's fetch of the stored book settle. */
async function alphaLoaded(): Promise<void> {
  await screen.findByRole('button', { name: /Download/ })
}

/** Click Download and wait for the packing to be under way. */
async function startDownload(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
  })
  expect(screen.getByRole('button', { name: /Packing/ })).toBeTruthy()
}

/** Click a picker row and let the book it names become the loaded one. */
async function pickBook(name: RegExp): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

/** The section showing the loaded book. */
function loadedSection(): HTMLElement {
  const heading = screen.getByText('Loaded')
  return heading.closest('section') as HTMLElement
}

describe('switching books while a download packs (#37)', () => {
  it('does not show the old book’s download failure under the newly picked book', async () => {
    seedSession()
    render(<PickerHost />)
    await alphaLoaded()
    await startDownload()

    // While Alpha packs, the remembered Beta row is still clickable and
    // replaces it as the loaded book.
    await pickBook(/^Beta Book/)
    expect(loadedSection().textContent).toContain('Beta Book')

    // Alpha's held piece read now fails, as a released book's reads do.
    await act(async () => {
      releasePacking?.()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // The failure is Alpha's, and Alpha is no longer displayed: it is
    // reported nowhere, and Beta's section is untouched.
    expect(screen.queryByText(/Could not download/)).toBeNull()
    expect(loadedSection().textContent).toContain('Beta Book')
  })

  it('still reports a download failure under the book it was started for', async () => {
    seedSession()
    render(<PickerHost />)
    await alphaLoaded()
    await startDownload()

    // The packing fails while Alpha is still the displayed book.
    await act(async () => {
      releasePacking?.()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(screen.getByText(/Could not download/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Packing/ })).toBeNull()
  })

  it('reports the failure under the book the user returns to mid-download', async () => {
    seedSession()
    render(<PickerHost />)
    await alphaLoaded()
    await startDownload()

    // Switch to Beta and back to Alpha while the download still packs.
    await pickBook(/^Beta Book/)
    await pickBook(/^Alpha Book/)
    expect(loadedSection().textContent).toContain('Alpha Book')
    // The packing is still under way, on the book it was started for.
    expect(screen.getByRole('button', { name: /Packing/ })).toBeTruthy()

    // Only now does Alpha's held piece read fail.
    await act(async () => {
      releasePacking?.()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // The failure is Alpha's, and Alpha is the book on show: it is reported
    // under Alpha, and the Download button is free for a retry.
    expect(loadedSection().textContent).toContain('Could not download')
    expect(screen.queryByRole('button', { name: /Packing/ })).toBeNull()
    const retry = screen.getByRole('button', { name: /^Download/ }) as HTMLButtonElement
    expect(retry.disabled).toBe(false)
  })
})