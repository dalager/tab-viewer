// @vitest-environment jsdom
// The hidden file input behind Import and "open a .sbk file": what it lets
// the reader pick, and what it hands on. Also the pattern for a test that
// renders a component.

import { cleanup, fireEvent, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FilePickerInput } from '@/components/FilePickerInput'
import { IMPORT_EXTENSIONS } from '@/lib/importedTabs'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

/** The rendered input, reached the way the app reaches it: through its ref. */
function renderPicker(onFiles: (files: File[]) => void = () => {}) {
  const inputRef = createRef<HTMLInputElement>()
  render(<FilePickerInput inputRef={inputRef} onFiles={onFiles} />)
  return inputRef.current!
}

describe('FilePickerInput', () => {
  it('hands on every picked file, as an array', () => {
    const onFiles = vi.fn()
    const input = renderPicker(onFiles)
    const picked = [new File(['a'], 'air.gp'), new File(['b'], 'bourree.gp5')]

    fireEvent.change(input, { target: { files: picked } })

    expect(onFiles).toHaveBeenCalledExactlyOnceWith(picked)
  })

  it('offers packed songbooks as well as every importable piece format', () => {
    const offered = renderPicker().accept.split(',')

    expect(offered).toContain('.sbk')
    expect(offered).toEqual(expect.arrayContaining(IMPORT_EXTENSIONS.map((ext) => `.${ext}`)))
  })

  it('takes several files at once and stays out of sight', () => {
    const input = renderPicker()

    expect(input.multiple).toBe(true)
    expect(input.hidden).toBe(true)
  })
})
