interface SidebarDrawerProps {
  /** Cover the score rather than sit beside it, as on a phone. */
  overlay: boolean
  onClose: () => void
  children: React.ReactNode
}

/** Holds the piece list: beside the score, or over it with a backdrop that closes it. */
export function SidebarDrawer({ overlay, onClose, children }: SidebarDrawerProps) {
  // One tree shape in both modes, so flipping `overlay` restyles the drawer
  // instead of remounting the list and losing its filter and paging state.
  return (
    <>
      {/* z-[25], not z-20: EmptyLibrary covers the same area at z-20 and comes
          later in the tree, so at equal stacking it would paint over the
          backdrop and swallow taps meant for it. Still below the panel's z-30. */}
      {overlay && (
        <button
          type="button"
          aria-label="Hide list"
          onClick={onClose}
          className="absolute inset-0 z-[25] bg-neutral-900/30"
        />
      )}
      <div
        className={
          overlay
            ? 'absolute inset-y-0 left-0 z-30 flex shadow-xl *:max-w-[85vw]'
            : 'contents'
        }
      >
        {children}
      </div>
    </>
  )
}
