// @vitest-environment jsdom
// Issue #3 guard: "Save & open" in the export dialog promises the new .sbk is
// stored in this browser and the app switches to it. When storing or opening
// fails, openBook resolves false instead of throwing; the dialog must show the
// failure and stay open for a retry, not close as if everything worked.

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportDialog } from '@/components/ExportDialog'
import type { Favorites } from '@/hooks/useFavorites'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

const TABS: TabEntry[] = [
  {
    book: 'local-book',
    id: 'song-one',
    title: 'Song One',
    artist: '',
    ext: 'gp5',
    file: 'data:text/plain;charset=utf-8,notarealtab',
  },
]

// One favourited piece, so the selection starts non-empty and the button live.
const FAVORITES: Favorites = { isFavorite: () => true, toggleFavorite: () => {} }

// The pieces are read over fetch when packed into the .sbk; serve them without
// touching the network (jsdom has no fetch of its own). Radix's dialog also
// needs a ResizeObserver, which jsdom lacks.
beforeEach(() => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }),
  )
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** Waits long enough for run()'s promise chain to settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

/** Renders the dialog as App does and clicks "Save & open". */
function saveAndOpen(openBook: (file: File) => Promise<unknown>) {
  const onOpenChange = vi.fn()
  const ui = render(
    <ExportDialog
      open
      onOpenChange={onOpenChange}
      tabs={TABS}
      bookName="Current Book"
      favorites={FAVORITES}
      onSaveAndOpen={openBook}
    />,
  )
  fireEvent.click(ui.getByRole('button', { name: /save & open/i }))
  return { onOpenChange, ...ui }
}

describe('ExportDialog "Save & open"', () => {
  it('keeps the dialog open with an error when storing or opening failed', async () => {
    // What useFileImport.openBook resolves when the IndexedDB write or the
    // load fails: false, never a thrown error.
    const openBook = vi.fn(async () => false)
    const { onOpenChange, getByText } = saveAndOpen(openBook)
    await settle()

    expect(openBook).toHaveBeenCalled()
    expect(getByText(/could not export/i)).toBeDefined()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('closes the dialog as success when the book was stored and opened', async () => {
    const openBook = vi.fn(async () => true)
    const { onOpenChange, queryByText } = saveAndOpen(openBook)
    await settle()

    expect(openBook).toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(queryByText(/could not export/i)).toBeNull()
  })
})