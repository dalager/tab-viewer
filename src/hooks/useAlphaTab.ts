import * as alphaTab from '@coderline/alphatab'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { type PlaybackControls, usePlaybackControls } from '@/hooks/usePlaybackControls'
import { type PlayerSettings, usePlayerSettings } from '@/hooks/usePlayerSettings'
import { type ScoreDisplay, useScoreDisplay } from '@/hooks/useScoreDisplay'
import { type Transport, useTransport } from '@/hooks/useTransport'
import { errorMessage, fetchBytes } from '@/lib/utils'
import { buildSettings, fileEncoding } from '@/score/settings'

export interface UseAlphaTab extends ScoreDisplay, PlaybackControls, PlayerSettings, Transport {
  /** True once the alphaTab instance exists and `loadFile` can be used. */
  ready: boolean
  isLoading: boolean
  error: string | null
  /**
   * Bumps once each render's bounds lookup is built (postRenderFinished, not
   * renderFinished, which fires before it exists); a bar link waits for it.
   */
  renderVersion: number
  /** Load a piece by URL; http for hosted songbooks, blob for .sbk pieces and imports. */
  loadFile: (url: string) => Promise<void>
  /** Stops playing and drops a load on its way, for when the open piece is not a score. */
  close: () => void
}

/**
 * The instance itself: created on the container, destroyed on unmount, and
 * the score it has loaded and rendered.
 *
 * The effect cleanup calls api.destroy(), which also covers React StrictMode's
 * double-mount in dev (two instances would otherwise mean two worker pairs).
 */
function useInstance(
  containerRef: RefObject<HTMLDivElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
) {
  const [api, setApi] = useState<alphaTab.AlphaTabApi | null>(null)
  const [score, setScore] = useState<alphaTab.model.Score | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [renderVersion, setRenderVersion] = useState(0)
  // Guards the instance's load-state events against stale renders: loadSeq is
  // bumped by every loadFile call, renderedSeq marks the selection whose bytes
  // last reached api.load, and nothing cancels an older render pipeline.
  const loadSeq = useRef(0)
  const renderedSeq = useRef(0)
  // useLoadFile records its place in the load order through these, keeping the
  // refs private to the hook that gates the events on them.
  const startLoad = useCallback(() => ++loadSeq.current, [])
  const isCurrentLoad = useCallback((token: number) => token === loadSeq.current, [])
  const markRendered = useCallback((token: number) => {
    renderedSeq.current = token
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const instance = new alphaTab.AlphaTabApi(el, buildSettings(viewportRef.current))
    setApi(instance)

    const onScoreLoaded = (s: alphaTab.model.Score) => {
      setScore(s)
      setError(null)
    }
    // A render finishing for a superseded piece says nothing about the load
    // now in flight, so it must not clear its loading state.
    const onRenderFinished = () => {
      if (renderedSeq.current === loadSeq.current) setIsLoading(false)
    }
    const onPostRenderFinished = () => setRenderVersion((v) => v + 1)
    const onError = (e: unknown) => {
      // The notification always stands — a playback-asset failure silences
      // every piece, stale or not — but only the load now in flight has its
      // loading ended by it; a superseded piece's error says nothing about
      // the piece being fetched.
      if (renderedSeq.current === loadSeq.current) setIsLoading(false)
      // alphaTab reports failed downloads of playback assets (the soundfont)
      // through this same error event; those are not render failures.
      const label =
        e instanceof alphaTab.FileLoadError ? 'Could not load a playback file: ' : 'Could not render this piece: '
      setError(`${label}${errorMessage(e)}`)
    }

    instance.scoreLoaded.on(onScoreLoaded)
    instance.renderFinished.on(onRenderFinished)
    instance.postRenderFinished.on(onPostRenderFinished)
    instance.error.on(onError)
    return () => {
      instance.scoreLoaded.off(onScoreLoaded)
      instance.renderFinished.off(onRenderFinished)
      instance.postRenderFinished.off(onPostRenderFinished)
      instance.error.off(onError)
      instance.destroy()
      setApi(null)
    }
  }, [containerRef, viewportRef])

  return { api, score, isLoading, setIsLoading, error, setError, renderVersion, startLoad, isCurrentLoad, markRendered }
}

/** Fetches a piece's file and hands it to alphaTab; a newer load supersedes an older one. */
function useLoadFile(
  api: alphaTab.AlphaTabApi | null,
  setIsLoading: (loading: boolean) => void,
  setError: (error: string | null) => void,
  startLoad: () => number,
  isCurrentLoad: (token: number) => boolean,
  markRendered: (token: number) => void,
) {
  return useCallback(
    async (url: string) => {
      if (!api) return
      setIsLoading(true)
      setError(null)
      // Guards against out-of-order responses when paging pieces quickly.
      const token = startLoad()
      try {
        const bytes = await fetchBytes(url)
        if (!isCurrentLoad(token)) return // superseded by a newer selection
        // Always load every track ([-1]); which ones are *rendered* is a separate
        // concern handled by renderTracks, so toggling needs no refetch.
        markRendered(token)
        // alphaTab reads the file with the settings it has at this moment.
        api.settings.importer.encoding = fileEncoding(bytes)
        api.load(bytes.buffer, [-1])
      } catch (e) {
        if (!isCurrentLoad(token)) return
        setIsLoading(false)
        setError(`Could not load this piece: ${errorMessage(e)}`)
      }
    },
    [api, setIsLoading, setError, startLoad, isCurrentLoad, markRendered],
  )
}

/** Leaves the score for a piece of another kind: nothing loading, nothing playing, no error. */
function useClose(
  setIsLoading: (loading: boolean) => void,
  setError: (error: string | null) => void,
  startLoad: () => number,
  stop: () => void,
) {
  return useCallback(() => {
    // Taking a place in the load order makes whatever is in flight a stale load.
    startLoad()
    setIsLoading(false)
    setError(null)
    stop()
  }, [setIsLoading, setError, startLoad, stop])
}

/**
 * Owns the single AlphaTabApi instance for the session, and is the only way
 * the rest of the app reaches it: callers get operations in the app's own
 * terms, never the api. The parts each own one concern: useTransport playing
 * and the cursor, usePlayerSettings how it sounds, usePlaybackControls the
 * practice controls, and useScoreDisplay zoom, layout, tracks and paging.
 */
export function useAlphaTab(
  containerRef: RefObject<HTMLDivElement | null>,
  viewportRef: RefObject<HTMLDivElement | null>,
): UseAlphaTab {
  const {
    api,
    score,
    isLoading,
    setIsLoading,
    error,
    setError,
    renderVersion,
    startLoad,
    isCurrentLoad,
    markRendered,
  } = useInstance(containerRef, viewportRef)
  const loadFile = useLoadFile(api, setIsLoading, setError, startLoad, isCurrentLoad, markRendered)
  const transport = useTransport(api)
  const close = useClose(setIsLoading, setError, startLoad, transport.stop)

  return {
    ...useScoreDisplay(api, score, renderVersion, viewportRef),
    ...usePlaybackControls(api, score),
    ...usePlayerSettings(api),
    ...transport,
    ready: api !== null,
    isLoading,
    error,
    renderVersion,
    loadFile,
    close,
  }
}
