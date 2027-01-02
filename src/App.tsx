import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EmptyLibrary } from '@/components/EmptyLibrary'
import { ExportDialog } from '@/components/ExportDialog'
import { FileDropOverlay } from '@/components/FileDropOverlay'
import { FilePickerInput } from '@/components/FilePickerInput'
import { ScoreView } from '@/components/ScoreView'
import { ShortcutHelp } from '@/components/ShortcutHelp'
import { SidebarDrawer } from '@/components/SidebarDrawer'
import { SongbookDialog } from '@/components/SongbookDialog'
import { TabCommandPalette } from '@/components/TabCommandPalette'
import { TabSidebar } from '@/components/TabSidebar'
import { Toolbar } from '@/components/Toolbar'
import { type UseAlphaTab, useAlphaTab } from '@/hooks/useAlphaTab'
import { useCollections } from '@/hooks/useCollections'
import { useCopyLink } from '@/hooks/useCopyLink'
import { useFavorites } from '@/hooks/useFavorites'
import { useFileDrop } from '@/hooks/useFileDrop'
import { useFileImport } from '@/hooks/useFileImport'
import { useFullscreen } from '@/hooks/useFullscreen'
import { useHotkeys } from '@/hooks/useHotkeys'
import { useImportedTabs } from '@/hooks/useImportedTabs'
import { type Overlay, useOverlay } from '@/hooks/useOverlay'
import { usePieceSelection } from '@/hooks/usePieceSelection'
import { useReader } from '@/hooks/useReader'
import { useSidebar } from '@/hooks/useSidebar'
import { useSongbooks } from '@/hooks/useSongbooks'
import { addCollectionParam, parseLocation } from '@/lib/permalink'
import { type PieceRef, pieceKey } from '@/lib/pieces'
import type { Songbook } from '@/lib/songbook'
import { SPEED_STEP } from '@/score/settings'
import { SHORTCUTS, type ShortcutActions } from '@/shortcuts'
import type { TabEntry } from '@/types'

/** Every piece on offer, as its book orders it: imports first, so they sit at the top of the sidebar. */
function allPieces(imported: TabEntry[], book: Songbook | null): TabEntry[] {
  return book ? [...imported, ...book.tabs] : imported
}

/** Section headings for the sidebar, by book URL. */
function bookNamesOf(book: Songbook | null): Record<string, string> {
  return book ? { [book.url]: book.name } : {}
}

/** The dialog to start in: a link that adds a collection opens the songbooks, to show it. */
function startOverlay(linkedCollection: string | null): Overlay | null {
  return linkedCollection ? 'songbooks' : null
}

/**
 * Loads the open piece into its reader, starting at its beginning on both
 * axes. Returns a way to do so again, for a piece that failed to load.
 */
function useShowPiece(
  score: Pick<UseAlphaTab, 'ready' | 'loadFile'>,
  piece: TabEntry | null,
  viewportRef: React.RefObject<HTMLDivElement | null>,
) {
  const { ready, loadFile } = score
  const show = useCallback(() => {
    if (!piece || !ready) return
    void loadFile(piece.file)
    // Horizontal layout pages sideways, so reset left as well as top: in Page
    // layout scrollLeft is always 0 and this changes nothing there.
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }, [piece, ready, loadFile, viewportRef])
  // Before the browser handles another key: until the load has started, the
  // piece before this one still passes for the open one (see useBarInView).
  useLayoutEffect(show, [show])
  return show
}

/**
 * The (1-based) bar to link to: the one under the cursor if it is showing,
 * else the first bar in view. While the open piece is loading, or failed to
 * load, the score on screen is still the piece before it, and its bars say
 * nothing about the open one: then the link is to the start. A song with
 * chords has no bars at all.
 */
function useBarInView(reader: UseAlphaTab, isSong: boolean): () => number | null {
  const { currentBar, topVisibleBar } = reader
  const scoreIsOpenPiece = !reader.isLoading && reader.error === null
  return useCallback(() => {
    if (isSong) return null
    return scoreIsOpenPiece ? (currentBar() ?? topVisibleBar()) + 1 : 1
  }, [isSong, scoreIsOpenPiece, currentBar, topVisibleBar])
}

interface ShortcutContext {
  score: UseAlphaTab
  selection: ReturnType<typeof usePieceSelection>
  overlay: ReturnType<typeof useOverlay>
  files: ReturnType<typeof useFileImport>
  fullscreen: ReturnType<typeof useFullscreen>
  copyLink: () => void
  toggleSidebar: () => void
}

interface ToolbarContext extends ShortcutContext {
  hasScore: boolean
  book: Songbook | null
  sidebarOpen: boolean
  linkCopied: boolean
}

/** The toolbar's state and handlers; its buttons mirror the shortcuts. */
function toolbarProps(ctx: ToolbarContext): React.ComponentProps<typeof Toolbar> {
  const { score, selection, overlay, files, fullscreen, book } = ctx
  return {
    tab: selection.selected,
    hasScore: ctx.hasScore,
    tracks: score.tracks,
    selectedTracks: score.selectedTracks,
    onTracksChange: score.setSelectedTracks,
    mutedTracks: score.mutedTracks,
    onToggleMute: score.toggleMute,
    looping: score.looping,
    onToggleLooping: score.toggleLooping,
    selection: score.selection,
    onClearSelection: score.clearSelection,
    scale: score.scale,
    layout: score.layout,
    isFullscreen: fullscreen.isFullscreen,
    canFullscreen: fullscreen.supported,
    sidebarOpen: ctx.sidebarOpen,
    isPlayerReady: score.isPlayerReady,
    isPlaying: score.isPlaying,
    metronome: score.metronome,
    speed: score.speed,
    onSpeedChange: score.setSpeed,
    guitarOnly: score.guitarOnly,
    onToggleGuitarOnly: score.toggleGuitarOnly,
    onPlayPause: score.playPause,
    onStop: score.stop,
    onToggleMetronome: score.toggleMetronome,
    onToggleSidebar: ctx.toggleSidebar,
    onCycleLayout: score.cycleLayout,
    onZoom: score.zoomBy,
    onResetZoom: score.resetZoom,
    onToggleFullscreen: fullscreen.toggle,
    onOpenPalette: overlay.opener('palette'),
    onOpenHelp: overlay.opener('help'),
    onImport: files.pickFiles,
    bookName: book?.name ?? null,
    bookDescription: book?.description ?? null,
    onOpenSongbooks: overlay.opener('songbooks'),
    linkCopied: ctx.linkCopied,
    linkBlocked: selection.linkBlocked,
    onCopyLink: ctx.copyLink,
  }
}

/** Escape backs out one step: a dialog, else a selection, else full screen. */
function escape({ overlay, score, fullscreen }: ShortcutContext): void {
  if (overlay.isOpen) overlay.close()
  else if (score.selection) score.clearSelection()
  else void fullscreen.exit()
}

/** What each keyboard shortcut in SHORTCUTS does. */
function shortcutActions(ctx: ShortcutContext): ShortcutActions {
  const { score, selection, overlay, files, fullscreen } = ctx
  return {
    pageDown: () => score.page(1),
    pageUp: () => score.page(-1),
    halfPageDown: () => score.page(1, 'half'),
    halfPageUp: () => score.page(-1, 'half'),
    scoreStart: () => score.scrollToEdge('start'),
    scoreEnd: () => score.scrollToEdge('end'),
    nextPiece: () => selection.goToPiece(1),
    previousPiece: () => selection.goToPiece(-1),
    openPalette: overlay.opener('palette'),
    copyLink: ctx.copyLink,
    openSongbooks: overlay.opener('songbooks'),
    openExport: overlay.opener('export'),
    openImport: files.pickFiles,
    toggleFullscreen: fullscreen.toggle,
    toggleSidebar: ctx.toggleSidebar,
    cycleLayout: score.cycleLayout,
    toggleTracks: score.toggleFirstTrackOnly,
    zoomIn: () => score.zoomBy(0.1),
    zoomOut: () => score.zoomBy(-0.1),
    resetZoom: score.resetZoom,
    playPause: score.playPause,
    stop: score.stop,
    toggleMetronome: score.toggleMetronome,
    toggleGuitarOnly: score.toggleGuitarOnly,
    toggleLoop: score.toggleLooping,
    slower: () => score.nudgeSpeed(-SPEED_STEP),
    faster: () => score.nudgeSpeed(SPEED_STEP),
    resetSpeed: () => score.setSpeed(1),
    toggleHelp: () => overlay.toggle('help'),
    escape: () => escape(ctx),
  }
}

export default function App() {
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const sidebar = useSidebar()
  const toggleSidebar = sidebar.toggle
  const imports = useImportedTabs()
  // The address is read once, here: which book, piece and bar to open first,
  // and a collection to add. Back/Forward is followed by usePieceSelection from then on.
  const [startLink] = useState(() => parseLocation())
  const [linkedCollection] = useState(() => addCollectionParam())
  const overlay = useOverlay(startOverlay(linkedCollection))
  const collections = useCollections(linkedCollection)
  const songbooks = useSongbooks(startLink.book)
  const book = songbooks.active
  const bookName = book ? book.name : null
  const bookUrl = book ? book.url : null
  const allTabs = useMemo(() => allPieces(imports.imported, book), [imports.imported, book])
  const bookNames = useMemo(() => bookNamesOf(book), [book])
  const favorites = useFavorites(bookUrl)
  const settled = imports.ready && songbooks.status !== 'loading'

  const score = useAlphaTab(canvasRef, viewportRef)
  const fullscreen = useFullscreen()

  const selection = usePieceSelection({
    startLink,
    tabs: allTabs,
    bookUrl,
    settled,
    loadBook: songbooks.load,
    renderVersion: score.renderVersion,
    seekToBar: score.seekToBar,
  })
  const { listed, selected, onBookLoaded, select } = selection
  const { reader, song, songViewportRef } = useReader(score, selected)

  const link = useCopyLink(selection.link, useBarInView(reader, song !== null))

  const { close: closeOverlay } = overlay
  const onBookOpened = useCallback(
    (opened: Songbook) => {
      onBookLoaded(opened)
      closeOverlay()
    },
    [onBookLoaded, closeOverlay],
  )
  const files = useFileImport({
    importFiles: imports.importFiles,
    openBookFile: songbooks.openFile,
    onBookOpened,
    select,
  })
  const drop = useFileDrop((dropped) => void files.importAll(dropped))

  const showAgain = useShowPiece(reader, selected, viewportRef)

  const copyLink = () => void link.copy()
  const context = { score: reader, selection, overlay, files, fullscreen, copyLink, toggleSidebar }
  // Picking the open piece leaves it as it is, so it plays on. Only if it
  // failed is it loaded again.
  const pick = (piece: PieceRef) => {
    select(piece)
    if (reader.error && pieceKey(piece) === selection.selectedKey) showAgain()
  }
  const pickFromList = (piece: PieceRef) => {
    pick(piece)
    sidebar.picked()
  }
  const actions = shortcutActions(context)
  useHotkeys(SHORTCUTS, actions, overlay.isOpen)

  return (
    <div
      className="relative flex h-dvh w-screen flex-col overflow-hidden bg-white"
      {...drop.handlers}
    >
      <FilePickerInput inputRef={files.inputRef} onFiles={(f) => void files.importAll(f)} />
      {drop.dragging && <FileDropOverlay />}

      <Toolbar
        {...toolbarProps({ ...context, hasScore: song === null, book, sidebarOpen: sidebar.open, linkCopied: link.copied })}
      />

      <div className="relative flex min-h-0 flex-1">
        {sidebar.open && (
          <SidebarDrawer overlay={sidebar.overlay} onClose={sidebar.close}>
            <TabSidebar
              tabs={listed}
              bookNames={bookNames}
              selectedKey={selection.selectedKey}
              favorites={favorites}
              onSelect={pickFromList}
              onRemove={(id) => void imports.removeImported(id)}
              onExport={overlay.opener('export')}
            />
          </SidebarDrawer>
        )}
        <ScoreView
          viewportRef={viewportRef}
          canvasRef={canvasRef}
          isLoading={reader.isLoading}
          error={reader.error ?? imports.error}
          cursorVisible={reader.cursorVisible}
          song={song}
          songViewportRef={songViewportRef}
        />
        {settled && allTabs.length === 0 && (
          <EmptyLibrary
            songbooks={songbooks}
            collections={collections}
            onLoaded={onBookLoaded}
            onOpenFile={files.pickFiles}
          />
        )}
      </div>

      <TabCommandPalette tabs={listed} {...overlay.dialogProps('palette')} onSelect={pickFromList} />
      <SongbookDialog
        onOpenFile={files.pickFiles}
        songbooks={songbooks}
        collections={collections}
        {...overlay.dialogProps('songbooks')}
        onLoaded={onBookLoaded}
      />
      <ExportDialog
        {...overlay.dialogProps('export')}
        tabs={allTabs}
        bookName={bookName}
        favorites={favorites}
        onSaveAndOpen={files.openBook}
      />
      <ShortcutHelp shortcuts={SHORTCUTS} {...overlay.dialogProps('help')} />
    </div>
  )
}
