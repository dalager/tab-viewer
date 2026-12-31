// @vitest-environment jsdom
// Issue #53 guard: a songbook loaded from a manifest with no songs is still a
// songbook — the picker shows it with an enabled Download button, and clicking
// Download must pack it into a fresh empty .sbk and hand it to the browser,
// instead of failing with the manual-export guard's "select at least one
// piece", an instruction with no selection UI to follow in this dialog. These
// tests drive the real SongbookPicker with the real useSongbooks; only fetch
// and the browser's download plumbing are stubbed.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SongbookPicker } from '@/components/SongbookDialog'
import type { UseCollections } from '@/hooks/useCollections'
import { useSongbooks } from '@/hooks/useSongbooks'
import { unpackSongbook } from '@/lib/sbk'

const ACTIVE_KEY = 'tab-viewer:songbook'
const EMPTY = 'https://books.test/empty/songbook.json'

/** The files handed to the browser as downloads, and the link clicks that carried them. */
let files: File[] = []
let clicked: { href: string; download: string }[] = []

beforeEach(() => {
  localStorage.clear()
  files = []
  clicked = []
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    if (String(input) !== EMPTY) throw new Error(`unexpected fetch of ${String(input)}`)
    const bytes = new TextEncoder().encode(
      JSON.stringify({ songbook: 1, name: 'Empty Book', songs: [] }),
    )
    return new Response(bytes as Uint8Array<ArrayBuffer>)
  })
  // jsdom has no blob URLs and no download behaviour: record what the download
  // link is handed instead of letting it navigate.
  const url = URL as unknown as {
    createObjectURL: (blob: Blob) => string
    revokeObjectURL: (kept: string) => void
  }
  url.createObjectURL = (blob: Blob) => {
    files.push(blob as File)
    return `blob:https://books.test/${files.length}`
  }
  url.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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

describe('downloading a zero-piece songbook (#53)', () => {
  it('packs the loaded empty book into a fresh .sbk instead of refusing', async () => {
    localStorage.setItem(ACTIVE_KEY, EMPTY)
    render(<PickerHost />)

    // The manifest with no songs loads and shows as such.
    await screen.findByText(/0 pieces/)
    const button = screen.getByRole('button', { name: /Download/ }) as HTMLButtonElement
    expect(button.disabled).toBe(false)

    await act(async () => {
      fireEvent.click(button)
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    // No refusal, and the browser was handed a file to download.
    expect(screen.queryByText(/Could not download/)).toBeNull()
    expect(clicked).toHaveLength(1)
    expect(clicked[0].href).toMatch(/^blob:/)
    expect(clicked[0].download).toBe('empty-book.sbk')

    // The file is a valid .sbk packing the empty songbook.
    const packed = unpackSongbook(new Uint8Array(await files[0].arrayBuffer())) as {
      manifest: { name: string; songs: unknown[] }
    }
    expect(packed.manifest.name).toBe('Empty Book')
    expect(packed.manifest.songs).toEqual([])
  })
})