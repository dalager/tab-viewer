// @vitest-environment jsdom
// Issue #29 guard: a disabled ToolButton must stay in hit testing, so its
// title tooltip — the reason it is disabled, e.g. "No piece is open" that
// CopyLinkButton passes — can still be shown while the button is disabled.
// The Button base class ships `disabled:pointer-events-none`, which drops the
// element from hit testing and silences exactly that tooltip. These tests
// render the real ToolButton in the Copy-link state, compile its rendered
// class list with the real Tailwind engine, and check that no rule removes
// pointer events while disabled.

import { __unstable__loadDesignSystem } from '@tailwindcss/node'
import { cleanup, render } from '@testing-library/react'
import { Link } from 'lucide-react'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolButton } from '@/components/ToolButton'

// Vitest's afterEach is not a global here, so React Testing Library cannot
// unmount what a test rendered by itself.
afterEach(cleanup)

/** The Copy-link button before a bar can be linked: disabled, with the
 * block reason carried only by the title. */
function renderDisabledCopyLink(): HTMLButtonElement {
  render(
    <ToolButton
      icon={Link}
      label="Copy link"
      title="No piece is open"
      onClick={() => {}}
      disabled
    />,
  )
  return document.querySelector('button')!
}

/** Whether the CSS Tailwind generates for `classes` sets pointer-events:
 * none while an element carrying one of them is disabled. */
async function blocksPointerEventsWhileDisabled(
  classes: string[],
): Promise<boolean> {
  const designSystem = await __unstable__loadDesignSystem('', { base: process.cwd() })
  const css = designSystem.candidatesToCss(classes).join('\n')
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(
    ([, selector, body]) =>
      selector.includes(':disabled') && /pointer-events:\s*none/.test(body),
  )
}

describe('the disabled Copy-link button and its tooltip (#29)', () => {
  it('keeps the block reason in the title of the disabled button', () => {
    const button = renderDisabledCopyLink()

    expect(button.disabled).toBe(true)
    expect(button.getAttribute('title')).toBe('No piece is open')
    expect(button.getAttribute('aria-label')).toBe('Copy link')
  })

  it('stays in hit testing while disabled, so the title tooltip is reachable', async () => {
    const button = renderDisabledCopyLink()

    expect(await blocksPointerEventsWhileDisabled([...button.classList])).toBe(false)
  })
})