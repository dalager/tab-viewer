// @vitest-environment jsdom
// Issue #16 guard: crossing the md=768px breakpoint flips SidebarDrawer's
// `overlay` prop, which must only restyle/reposition the piece list. The same
// live TabSidebar has to survive the change — it stays open with the typed
// filter, the "N of M" count and the paging intact — because App keeps one
// SidebarDrawer across width changes and useSidebar keeps `open`.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarDrawer } from '@/components/SidebarDrawer'
import { TabSidebar } from '@/components/TabSidebar'
import { useSidebar } from '@/hooks/useSidebar'
import type { TabEntry } from '@/types'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)
afterEach(() => {
  vi.unstubAllGlobals()
})

const WIDE = '(min-width: 768px)'

/** Whether the viewport counts as wide right now; the tests rotate it. */
let wide = false
/** The matchMedia change handlers useMediaQuery subscribed to. */
const listeners = new Set<() => void>()

beforeEach(() => {
  wide = false
  listeners.clear()
  // A controllable stand-in for window.matchMedia: `rotate` flips the width
  // the way a resize does, and tells its subscribers the query changed.
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return query === WIDE ? wide : false
    },
    onchange: null,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
    dispatchEvent: () => false,
  }))
})

/** Rotate the viewport across md=768px, firing the change events. */
function rotate(value: boolean): void {
  wide = value
  act(() => {
    for (const fn of [...listeners]) fn()
  })
}

const book = 'https://books.example/b1'
const tabs: TabEntry[] = ['Alpha', 'Alto', 'Beta', 'Gamma'].map((title) => ({
  book,
  id: title.toLowerCase(),
  title,
  artist: '',
  ext: 'gp5',
  file: `${book}/${title.toLowerCase()}.gp5`,
}))

/** Same wiring as App.tsx: one open drawer whose overlay follows the width. */
function Harness() {
  const sidebar = useSidebar()
  return (
    <div>
      <button type="button" onClick={sidebar.toggle}>
        toggle drawer
      </button>
      {sidebar.open && (
        <SidebarDrawer overlay={sidebar.overlay} onClose={sidebar.close}>
          <TabSidebar
            tabs={tabs}
            bookNames={{}}
            selectedKey={null}
            onSelect={() => {}}
            favorites={{ isFavorite: () => false, toggleFavorite: () => {} }}
            onRemove={() => {}}
            onExport={() => {}}
          />
        </SidebarDrawer>
      )}
    </div>
  )
}

/** The "N of M" counter under the filter box, e.g. "2 of 4". */
function counterText(): string {
  const p = Array.from(document.querySelectorAll('p')).find((el) =>
    /^\d+ of \d+$/.test(el.textContent ?? ''),
  )
  return p?.textContent ?? '(missing)'
}

describe('SidebarDrawer across the md breakpoint (#16)', () => {
  it('keeps the list mounted when a phone rotates to landscape', () => {
    render(<Harness />)
    // Phone portrait: the drawer starts closed, so open it.
    fireEvent.click(screen.getByRole('button', { name: 'toggle drawer' }))

    const input = screen.getByLabelText('Filter pieces')
    fireEvent.change(input, { target: { value: 'Al' } })
    expect((input as HTMLInputElement).value).toBe('Al')
    expect(counterText()).toBe('2 of 4')

    // Rotate to landscape: the width crosses md, so `overlay` flips to false.
    rotate(true)

    // The drawer stays open with the SAME list state: neither the filter nor
    // the count was reset by a remounted TabSidebar.
    expect((screen.getByLabelText('Filter pieces') as HTMLInputElement).value).toBe('Al')
    expect(counterText()).toBe('2 of 4')
  })

  it('keeps the list mounted when a desktop shrinks below md', () => {
    // Wide from the start: the drawer begins open, beside the score.
    wide = true
    render(<Harness />)
    const input = screen.getByLabelText('Filter pieces')
    fireEvent.change(input, { target: { value: 'Al' } })
    expect(counterText()).toBe('2 of 4')

    // Shrink below md: `overlay` flips back to true, adding the backdrop.
    rotate(false)

    expect((screen.getByLabelText('Filter pieces') as HTMLInputElement).value).toBe('Al')
    expect(counterText()).toBe('2 of 4')
    // The overlay's backdrop is there now, and closing the drawer still works.
    fireEvent.click(screen.getByRole('button', { name: 'Hide list' }))
    expect(screen.queryByLabelText('Filter pieces')).toBeNull()
  })
})