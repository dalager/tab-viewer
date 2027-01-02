import { defaultFilter } from 'cmdk'
import { isChordSheet } from '@/chords/files'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { isImported, type PieceRef, pieceKey } from '@/lib/pieces'
import type { TabEntry } from '@/types'

interface TabCommandPaletteProps {
  tabs: TabEntry[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (piece: PieceRef) => void
}

/**
 * cmdk scores an item's whole value when filtering, and here the value holds
 * pieceKey — a book URL plus id that nobody searches by. Score the keywords
 * (the titles) instead, so search keeps matching titles alone.
 */
function filterByTitle(_value: string, search: string, keywords?: string[]): number {
  return defaultFilter((keywords ?? []).join(' '), search, [])
}

export function TabCommandPalette({
  tabs,
  open,
  onOpenChange,
  onSelect,
}: TabCommandPaletteProps) {
  const imported = tabs.filter(isImported)
  const bundled = tabs.filter((t) => !isImported(t))
  const groups = {
    imported,
    songs: bundled.filter(isChordSheet),
    pieces: bundled.filter((t) => !isChordSheet(t)),
  }

  const renderItem = (tab: TabEntry) => (
    // Titles repeat across tabs, but cmdk identifies items by their value
    // string, so duplicates would share a highlighted row. pieceKey names
    // each piece uniquely; the title stays searchable through keywords.
    <CommandItem
      key={pieceKey(tab)}
      value={pieceKey(tab)}
      keywords={[tab.title]}
      onSelect={() => {
        onSelect(tab)
        onOpenChange(false)
      }}
    >
      <span className="flex-1 truncate">{tab.title}</span>
      <span className="shrink-0 text-xs uppercase text-neutral-400">{tab.ext}</span>
    </CommandItem>
  )

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Find a piece"
      description="Search the collection"
    >
      {/* This shadcn build's CommandDialog does not wrap children in Command,
          so cmdk's context has to be provided here. */}
      <Command filter={filterByTitle}>
        <CommandInput placeholder="Search pieces…" />
        <CommandList className="max-h-[60vh]">
          <CommandEmpty>No pieces found.</CommandEmpty>
          {Object.entries(groups).map(
            ([name, group]) =>
              group.length > 0 && (
                <CommandGroup key={name} heading={`${group.length} ${name}`}>
                  {group.map(renderItem)}
                </CommandGroup>
              ),
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
