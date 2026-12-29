// @vitest-environment jsdom
// Which dialog is open: at most one at a time, whether a button, a shortcut,
// a link or the dialog itself changes it. Also the pattern for a test that
// renders a hook: most tests here need no DOM, and a file that does asks for
// one in its first line.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useOverlay } from '@/hooks/useOverlay'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

describe('useOverlay', () => {
  it('starts with every dialog closed', () => {
    const { result } = renderHook(() => useOverlay())

    expect(result.current.isOpen).toBe(false)
    expect(result.current.dialogProps('help').open).toBe(false)
  })

  it('starts with the dialog a link asked for', () => {
    const { result } = renderHook(() => useOverlay('songbooks'))

    expect(result.current.isOpen).toBe(true)
    expect(result.current.dialogProps('songbooks').open).toBe(true)
  })

  it('replaces the open dialog when another one is opened', () => {
    const { result } = renderHook(() => useOverlay())

    act(() => result.current.opener('help')())
    act(() => result.current.opener('export')())

    expect(result.current.dialogProps('help').open).toBe(false)
    expect(result.current.dialogProps('export').open).toBe(true)
  })

  it('closes a dialog when it is toggled a second time', () => {
    const { result } = renderHook(() => useOverlay())

    act(() => result.current.toggle('palette'))
    expect(result.current.dialogProps('palette').open).toBe(true)

    act(() => result.current.toggle('palette'))
    expect(result.current.isOpen).toBe(false)
  })

  it('follows a dialog that opens or closes itself', () => {
    const { result } = renderHook(() => useOverlay('help'))

    act(() => result.current.dialogProps('help').onOpenChange(false))
    expect(result.current.isOpen).toBe(false)

    act(() => result.current.dialogProps('export').onOpenChange(true))
    expect(result.current.dialogProps('export').open).toBe(true)
  })

  it('closes whatever is open', () => {
    const { result } = renderHook(() => useOverlay('export'))

    act(() => result.current.close())

    expect(result.current.isOpen).toBe(false)
  })
})
