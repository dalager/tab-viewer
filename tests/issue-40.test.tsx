// @vitest-environment jsdom
// Issue #40 guard: retrying one collection refetches only that collection,
// and a retry response that a newer fetch has outlasted must not replace the
// result that newer fetch stored. The retry used to bump a counter the fetch
// effect depends on, so the effect refetched every saved collection; a
// transient failure on one of those unrequested refetches replaced the
// healthy collection's stored result and showed it as broken although the
// user only retried the other.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCollectionListings } from '@/hooks/useCollectionListings'

/** The collection whose host always answers 503. */
const BROKEN_FOLDER = 'https://broken.example/'
const BROKEN_DOC = 'https://broken.example/collection.json'
/** The collection whose host serves the collection once, then hiccups. */
const HEALTHY_FOLDER = 'https://healthy.example/'
const HEALTHY_DOC = 'https://healthy.example/collection.json'
/** The collection whose host answers 503, hangs on the next visit, then serves. */
const FLAKY_FOLDER = 'https://flaky.example/'
const FLAKY_DOC = 'https://flaky.example/collection.json'
/** The collection added while the flaky one's hung retry is in flight. */
const STEADY_FOLDER = 'https://steady.example/'
const STEADY_DOC = 'https://steady.example/collection.json'
const DOC_BODY = JSON.stringify({
  collection: 1,
  name: 'Easy pieces',
  books: [{ url: 'week-1.sbk', name: 'Week 1' }],
})

/** Every url fetch was asked for, in order. */
let calls: string[]
/** Resolves the flaky host's hung visit, whenever the test lets it. */
let releaseHang: ((response: Response) => void) | undefined

beforeEach(() => {
  calls = []
  releaseHang = undefined
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const href = String(input)
    calls.push(href)
    if (href === BROKEN_DOC || href === BROKEN_FOLDER || href === FLAKY_FOLDER) {
      return new Response(null, { status: 503, statusText: 'Service Unavailable' })
    }
    if (href === HEALTHY_DOC) {
      // The healthy host serves the collection on its first visit and fails
      // like a network hiccup would on any later visit.
      const visits = calls.filter((c) => c === HEALTHY_DOC).length
      if (visits === 1) return new Response(DOC_BODY)
      throw new TypeError('Failed to fetch')
    }
    if (href === FLAKY_DOC) {
      // The flaky host answers 503, hangs on the visit after that, then serves.
      const visits = calls.filter((c) => c === FLAKY_DOC).length
      if (visits === 1) {
        return new Response(null, { status: 503, statusText: 'Service Unavailable' })
      }
      if (visits === 2) {
        return new Promise<Response>((resolve) => {
          releaseHang = resolve
        })
      }
      return new Response(DOC_BODY)
    }
    if (href === STEADY_DOC) return new Response(DOC_BODY)
    return new Response(null, { status: 404, statusText: 'Not Found' })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Let pending fetches and state updates land. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

describe('retrying one collection (#40)', () => {
  it('refetches only the retried collection and leaves the healthy one ready', async () => {
    const saved = [
      { url: BROKEN_FOLDER, name: 'Broken' },
      { url: HEALTHY_FOLDER, name: 'Healthy' },
    ]
    const { result } = renderHook(() => useCollectionListings(saved))
    const listingOf = (url: string) => result.current.listings.find((l) => l.url === url)!
    await settle()

    // The starting state the issue describes: one broken, one healthy.
    expect(listingOf(BROKEN_FOLDER).status).toBe('error')
    expect(listingOf(HEALTHY_FOLDER).status).toBe('ready')

    // The user clicks Retry on the broken collection only.
    act(() => {
      result.current.retry(BROKEN_FOLDER)
    })
    await settle()

    // The broken collection was fetched again, and still fails.
    expect(calls.filter((c) => c === BROKEN_DOC)).toHaveLength(2)
    expect(listingOf(BROKEN_FOLDER).status).toBe('error')

    // The healthy collection was not asked again: its stored result, books
    // and all, stands.
    expect(calls.filter((c) => c === HEALTHY_DOC)).toHaveLength(1)
    expect(listingOf(HEALTHY_FOLDER)).toEqual({
      url: HEALTHY_FOLDER,
      name: 'Healthy',
      status: 'ready',
      collection: {
        name: 'Easy pieces',
        books: [{ url: 'https://healthy.example/week-1.sbk', name: 'Week 1' }],
      },
    })
  })

  it('does not let a retry response outlasted by a newer fetch replace that newer result', async () => {
    const { result, rerender } = renderHook((props: { saved: { url: string; name: string }[] }) =>
      useCollectionListings(props.saved),
    { initialProps: { saved: [{ url: FLAKY_FOLDER, name: 'Flaky' }] } })
    const listingOf = (url: string) => result.current.listings.find((l) => l.url === url)!
    await settle()

    // The flaky collection starts broken, so its Retry is on offer.
    expect(listingOf(FLAKY_FOLDER).status).toBe('error')

    // The user clicks Retry, and the host hangs on the request.
    act(() => {
      result.current.retry(FLAKY_FOLDER)
    })
    await settle()
    expect(listingOf(FLAKY_FOLDER).status).toBe('loading')
    expect(releaseHang).toBeDefined()

    // Another collection is added while the retry hangs. That refetches the
    // flaky one, and this newer request succeeds.
    rerender({
      saved: [
        { url: FLAKY_FOLDER, name: 'Flaky' },
        { url: STEADY_FOLDER, name: 'Steady' },
      ],
    })
    await settle()
    expect(listingOf(FLAKY_FOLDER).status).toBe('ready')
    expect(listingOf(STEADY_FOLDER).status).toBe('ready')

    // The hung retry finally answers with a 503 hiccup, after the newer
    // result it must not replace.
    act(() => {
      releaseHang!(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
    })
    await settle()
    expect(listingOf(FLAKY_FOLDER)).toEqual({
      url: FLAKY_FOLDER,
      name: 'Flaky',
      status: 'ready',
      collection: {
        name: 'Easy pieces',
        books: [{ url: 'https://flaky.example/week-1.sbk', name: 'Week 1' }],
      },
    })
  })
})