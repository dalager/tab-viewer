// Issue #12: paging must move in the requested direction even when the
// nearest staff-system boundary sits behind the current scroll position.
// Snapping to a boundary on the wrong side scrolls backwards on PageDown
// (forwards on PageUp); the proportional page must take over instead, while
// boundaries on the correct side still snap as before.

import { describe, expect, it, vi } from 'vitest'
import { pageBy } from '@/score/paging'

interface Viewport {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  scrollTo: ReturnType<typeof vi.fn>
  scrollBy: ReturnType<typeof vi.fn>
}

/** A scroll container 1000px tall whose content ends at `scrollHeight`. */
function viewport(state: Partial<Viewport> = {}) {
  const vp: Viewport = {
    scrollTop: 0,
    clientHeight: 1000,
    scrollHeight: 5000,
    scrollTo: vi.fn(),
    scrollBy: vi.fn(),
    ...state,
  }
  return vp
}

const asElement = (vp: Viewport) => vp as unknown as HTMLElement

/** Where pageBy asked the viewport to land vertically. */
const scrolledTo = (vp: Viewport) => vp.scrollTo.mock.calls[0][0].top

describe('pageBy keeps its direction (#12)', () => {
  it('PageDown inside a system taller than a page falls back to the plain page', () => {
    // One system spans y=[400,3000) and the fold sits at 800 inside it: the
    // only boundary is behind the scroll position, so no usable snap exists.
    const vp = viewport({ scrollTop: 800, scrollHeight: 4000 })
    pageBy(asElement(vp), [400], 1, false)
    expect(scrolledTo(vp)).toBe(1720)
  })

  it('PageUp inside such a system does not jump forward to the next system', () => {
    const vp = viewport({ scrollTop: 2500, scrollHeight: 5000 })
    pageBy(asElement(vp), [400, 3000], -1, false)
    expect(scrolledTo(vp)).toBe(1580)
  })

  it('half-page scrolling keeps the same direction inside a tall system', () => {
    // 0.46 is PAGE_FRACTION / 2, the fraction the half-page keys send.
    const vp = viewport({ scrollTop: 800, scrollHeight: 4000 })
    pageBy(asElement(vp), [400], 1, false, 0.46)
    expect(scrolledTo(vp)).toBe(1260)
  })

  it('still snaps PageDown forward to a boundary within reach', () => {
    const vp = viewport({ scrollTop: 800, scrollHeight: 5000 })
    pageBy(asElement(vp), [400, 1200, 3000], 1, false)
    expect(scrolledTo(vp)).toBe(1200)
  })

  it('still snaps PageUp back to a boundary within reach', () => {
    const vp = viewport({ scrollTop: 2500, scrollHeight: 5000 })
    pageBy(asElement(vp), [400, 2000, 3000], -1, false)
    expect(scrolledTo(vp)).toBe(2000)
  })
})