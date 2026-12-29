/**
 * Paging and visibility as plain scroll math. The staff-system tops and bar
 * positions come from score/bounds.ts, which is what knows alphaTab's layout.
 */

/** Fraction of the viewport advanced by a full page, leaving a little overlap. */
export const PAGE_FRACTION = 0.92

/** A master bar (0-based) and where it starts along the scroll axis. */
export interface BarStart {
  index: number
  start: number
}

/** Below this delta the snap target is effectively the current position. */
const DEAD_ZONE_PX = 8

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Advance one page, snapping the fold to a staff-system boundary so no system
 * is sliced in half. Falls back to plain proportional scrolling whenever bounds
 * are unavailable or the snap would not move.
 */
export function pageBy(
  viewport: HTMLElement,
  tops: number[],
  direction: 1 | -1,
  horizontal: boolean,
  fraction = PAGE_FRACTION,
): void {
  // Horizontal layout is a single system: snapping is meaningless.
  if (horizontal) {
    viewport.scrollBy({ left: direction * viewport.clientWidth * fraction, behavior: 'smooth' })
    return
  }

  const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
  const naive = viewport.scrollTop + direction * viewport.clientHeight * fraction

  let target = naive

  if (tops.length > 0) {
    const candidate =
      direction === 1
        ? // last boundary at or above the naive fold
          tops.reduce<number | null>((best, y) => (y <= naive ? y : best), null)
        : // first boundary at or below it
          tops.reduce<number | null>((best, y) => (best === null && y >= naive ? y : best), null)

    // A snap counts only when it moves in the requested direction: a boundary
    // behind the fold would scroll backwards, so keep the proportional target.
    if (candidate !== null && (candidate - viewport.scrollTop) * direction >= DEAD_ZONE_PX) {
      target = candidate
    }
  }

  viewport.scrollTo({ top: clamp(target, 0, maxScroll), behavior: 'smooth' })
}

/** Scrolls to the start or end of the score: sideways in the horizontal layout. */
export function scrollToEdge(viewport: HTMLElement, edge: 'start' | 'end', horizontal = false): void {
  const room = horizontal
    ? viewport.scrollWidth - viewport.clientWidth
    : viewport.scrollHeight - viewport.clientHeight
  const offset = edge === 'start' ? 0 : Math.max(0, room)
  viewport.scrollTo({ [horizontal ? 'left' : 'top']: offset, behavior: 'smooth' })
}

/** Slack so a bar sitting right at the fold still counts as visible. */
const VISIBLE_TOLERANCE_PX = 4

/**
 * Index of the first master bar that starts at or past `scrollPosition`
 * (scrollTop, or scrollLeft in Horizontal layout). Scrolled past every bar
 * that is the bar straddling the fold; falls back to 0 without bars.
 */
export function firstVisibleBar(bars: BarStart[], scrollPosition: number): number {
  const fold = scrollPosition - VISIBLE_TOLERANCE_PX
  let first: number | null = null
  let straddling: BarStart | null = null
  for (const bar of bars) {
    if (bar.start >= fold && (first === null || bar.index < first)) first = bar.index
    else if (bar.start < fold && (straddling === null || bar.start > straddling.start)) straddling = bar
  }
  if (first !== null) return first
  // Past the end of the score no bar starts at the fold: the bar straddling
  // it is the one at the top of the view, so name it instead of falling back
  // to bar 0, once the fold has moved clearly (more than the tolerance) past
  // its start. A bar sitting right at the fold keeps the plain fallback.
  if (straddling !== null && fold - straddling.start > VISIBLE_TOLERANCE_PX) return straddling.index
  return 0
}
