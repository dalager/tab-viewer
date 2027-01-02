import { type RefObject, useCallback, useRef, useState } from 'react'
import type { ChordSheet } from '@/chords/chordpro'
import { readChordSheet } from '@/chords/files'
import type { UseAlphaTab } from '@/hooks/useAlphaTab'
import { errorMessage, fetchBytes } from '@/lib/utils'
import { pageBy, pageFraction, scrollToEdge } from '@/score/paging'
import { clampScale } from '@/score/settings'

/** What a song with chords does in its own way; the names are the score's. */
type Reading = Pick<
  UseAlphaTab,
  'loadFile' | 'isLoading' | 'error' | 'scale' | 'zoomBy' | 'resetZoom' | 'page' | 'scrollToEdge'
>

export interface UseChordSheet extends Reading {
  /** The file last asked for: on a change of song, the one before until its load starts. */
  url: string | null
  /** The song in that file, or null until it has loaded. */
  sheet: ChordSheet | null
}

interface LoadState {
  url: string | null
  sheet: ChordSheet | null
  isLoading: boolean
  error: string | null
}

const IDLE: LoadState = { url: null, sheet: null, isLoading: false, error: null }

/** Fetches and reads a song; a newer load supersedes an older one. */
function useLoadSheet() {
  const [state, setState] = useState(IDLE)
  const latest = useRef(0)

  const loadFile = useCallback(async (url: string) => {
    const token = ++latest.current
    const asked = { ...IDLE, url }
    setState({ ...asked, isLoading: true })
    let next: LoadState
    try {
      next = { ...asked, sheet: readChordSheet(await fetchBytes(url)) }
    } catch (e) {
      next = { ...asked, error: `Could not load this song: ${errorMessage(e)}` }
    }
    if (token === latest.current) setState(next)
  }, [])

  return { ...state, loadFile }
}

/** Zoom for songs, kept apart from the score's: a size that suits one need not suit the other. */
function useSheetZoom() {
  const [scale, setScale] = useState(1)
  const zoomBy = useCallback((delta: number) => {
    setScale((now) => clampScale(now + delta))
  }, [])
  const resetZoom = useCallback(() => setScale(1), [])
  return { scale, zoomBy, resetZoom }
}

/** Where each line starts in the scrolled content, so that a page never cuts one in half. */
function lineTops(viewport: HTMLElement): number[] {
  const origin = viewport.getBoundingClientRect().top - viewport.scrollTop
  return Array.from(
    viewport.querySelectorAll('[data-fold]'),
    (line) => line.getBoundingClientRect().top - origin,
  )
}

function useSheetScrolling(viewportRef: RefObject<HTMLDivElement | null>) {
  const page = useCallback(
    (direction: 1 | -1, size: 'full' | 'half' = 'full') => {
      const viewport = viewportRef.current
      if (!viewport) return
      pageBy(viewport, lineTops(viewport), direction, false, pageFraction(size))
    },
    [viewportRef],
  )
  const toEdge = useCallback(
    (edge: 'start' | 'end') => {
      if (viewportRef.current) scrollToEdge(viewportRef.current, edge)
    },
    [viewportRef],
  )
  return { page, scrollToEdge: toEdge }
}

/** The open song with chords: loading it, its size, and scrolling through it. */
export function useChordSheet(viewportRef: RefObject<HTMLDivElement | null>): UseChordSheet {
  return { ...useLoadSheet(), ...useSheetZoom(), ...useSheetScrolling(viewportRef) }
}
