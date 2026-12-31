// @vitest-environment jsdom
// Issue #30 guard: in the export dialog, Enter in the "Filter pieces…" box
// is the "confirm the filter" gesture and must not export: it has to stop
// the browser's implicit form submission (the form's single submit button)
// from handing a .sbk to the browser unprompted. Enter in the Songbook name
// field and the explicit "Download .sbk" button keep exporting, as they do
// today (tests/e2e/files.spec.ts relies on the former).

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportDialog } from '@/components/ExportDialog'
import type { Favorites } from '@/hooks/useFavorites'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)
afterEach(() => {
  vi.unstubAllGlobals()
})

const TABS: TabEntry[] = [
  {
    book: 'local-book',
    id: 'song-one',
    title: 'Song One',
    artist: '',
    ext: 'gp5',
    file: 'data:text/plain;charset=utf-8,notarealtab',
  },
  {
    book: 'local-book',
    id: 'song-two',
    title: 'Song Two',
    artist: '',
    ext: 'gp5',
    file: 'data:text/plain;charset=utf-8,notarealtab',
  },
]

// Every piece counts as favourited, so the selection starts non-empty and the
// download button live, as it is with a real songbook open.
const FAVORITES: Favorites = { isFavorite: () => true, toggleFavorite: () => {} }

// How often the dialog handed a file to the browser as a download:
// downloadFile() starts with URL.createObjectURL(file).
let downloads = 0

// jsdom implements none of the HTML spec's implicit submission: Enter in a
// text input does not submit its form on its own. The tests install the
// platform behaviour the issue relies on — Enter in a single-line input of a
// form with exactly one enabled submit button submits that form, unless the
// keydown was cancelled, which is how a component opts out. Textareas never
// implicitly submit, as in browsers. The shim assumes nothing about the
// component under test; it fires only when the native preconditions hold.
const SINGLE_LINE_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password', 'number'])

function emulateImplicitSubmission(event: Event): void {
  const e = event as KeyboardEvent
  if (e.key !== 'Enter' || e.defaultPrevented) return
  if (!(e.target instanceof HTMLInputElement)) return
  if (!SINGLE_LINE_TYPES.has((e.target.getAttribute('type') ?? 'text').toLowerCase())) return
  const form = e.target.form
  if (!form) return
  const submitButtons = Array.from(
    form.querySelectorAll('button[type="submit"], input[type="submit"]'),
  ).filter((button) => button instanceof HTMLButtonElement && !button.disabled)
  // A browser activates its single submit button; that activation is the submit.
  if (submitButtons.length !== 1) return
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

// The pieces are read over fetch when packed into the .sbk; serve them without
// touching the network. Radix's dialog also needs a ResizeObserver, which
// jsdom lacks. jsdom has neither blob URLs nor the navigation an anchor click
// would start, so all of those are stubbed.
beforeEach(() => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }),
  )
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
  downloads = 0
  URL.createObjectURL = () => {
    downloads += 1
    return `blob:mock/${downloads}`
  }
  URL.revokeObjectURL = () => {}
  HTMLAnchorElement.prototype.click = () => {}
  document.addEventListener('keydown', emulateImplicitSubmission)
})
afterEach(() => {
  document.removeEventListener('keydown', emulateImplicitSubmission)
})

/** Renders the dialog as App does and reports whether it was asked to close. */
function renderDialog() {
  const onOpenChange = vi.fn()
  const ui = render(
    <ExportDialog
      open
      onOpenChange={onOpenChange}
      tabs={TABS}
      bookName="Current Book"
      favorites={FAVORITES}
      onSaveAndOpen={async () => {}}
    />,
  )
  return { onOpenChange, ...ui }
}

/** Waits long enough for run()'s promise chain to settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

describe('ExportDialog Enter handling (#30)', () => {
  it('does not download when Enter confirms the filter', async () => {
    const { onOpenChange, getByLabelText, queryByText } = renderDialog()
    const filter = getByLabelText('Filter pieces to export')
    // The box narrows the list, as its aria-label promises.
    fireEvent.change(filter, { target: { value: 'Song One' } })
    expect(queryByText('Song Two')).toBeNull()
    expect(queryByText('Song One')).toBeTruthy()

    // The natural "confirm filter" gesture must not export anything.
    fireEvent.keyDown(filter, { key: 'Enter' })
    await settle()

    expect(downloads).toBe(0)
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('still downloads when Enter confirms the songbook name', async () => {
    const { onOpenChange, getByLabelText } = renderDialog()
    const name = getByLabelText('Songbook name')
    fireEvent.change(name, { target: { value: 'Renamed book' } })

    // Only the filter box opts out of implicit submission: the name field
    // keeps the Enter-to-export gesture the e2e flow asserts.
    fireEvent.keyDown(name, { key: 'Enter' })
    await settle()

    expect(downloads).toBe(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('still downloads from the explicit Download .sbk button', async () => {
    const { getByRole } = renderDialog()
    fireEvent.click(getByRole('button', { name: /download \.sbk/i }))
    await settle()

    expect(downloads).toBe(1)
  })
})