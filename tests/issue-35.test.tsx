// @vitest-environment jsdom
// Issue #35 guard: at the bottom of a piece, with the view scrolled past the
// start of every bar, the bar at the top of the view is the one straddling
// the fold. topVisibleBar must name a bar of the last staff system, never
// fall back to bar 0, so 'c' links to the bars on screen; the documented
// rules at and inside the score stay as they are.

import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type * as alphaTab from '@coderline/alphatab'
import { useScoreDisplay } from '@/hooks/useScoreDisplay'
import { firstVisibleBar } from '@/score/paging'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

describe('firstVisibleBar scrolled past every bar start (#35)', () => {
  // The claimed input: the last bar starts at 2000, the view sits at 3000.
  const bars = [
    { index: 0, start: 0 },
    { index: 5, start: 2000 },
  ]

  it('names the last bar before the fold instead of falling back to bar 0', () => {
    expect(firstVisibleBar(bars, 3000)).toBe(5)
  })

  it('keeps the documented rule at and inside the score', () => {
    expect(firstVisibleBar(bars, 0)).toBe(0)
    expect(firstVisibleBar(bars, 1000)).toBe(5)
    expect(firstVisibleBar([], 3000)).toBe(0)
  })
})

describe('useScoreDisplay at the bottom of a long piece (#35)', () => {
  it('reports a bar of the last staff system for the copy link', () => {
    // Four systems of six bars, every bar starting at its system's top
    // (y = s * 300). The surface ends at y = 1200 with trailing content
    // below, so the container scrolls to 1000 (1800 - 800): the fold (996)
    // is past the last system's start (900), and nothing is played yet.
    const staffSystems = Array.from({ length: 4 }, (_, s) => ({
      realBounds: { y: s * 300 },
      bars: Array.from({ length: 6 }, (_, b) => ({
        index: s * 6 + b,
        realBounds: { x: b * 100, y: s * 300 },
      })),
    }))
    const api = { boundsLookup: { staffSystems } } as unknown as alphaTab.AlphaTabApi
    const viewport = {
      scrollTop: 1000,
      scrollLeft: 0,
      querySelector: () => null, // no .at-surface wrapper: the origin stays (0, 0)
    } as unknown as HTMLDivElement

    const { result } = renderHook(() => useScoreDisplay(api, null, 0, { current: viewport }))
    const top = result.current.topVisibleBar()

    // App.tsx: barInView = (currentBar() ?? topVisibleBar()) + 1, and the
    // cursor is null until playback, so 'c' links to this bar + 1.
    expect(top).toBeGreaterThanOrEqual(18)
    expect(top).toBeLessThanOrEqual(23)
  })
})