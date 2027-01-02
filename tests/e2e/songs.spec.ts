// Songs with chords (ChordPro): shown as lyrics with the chords above them, in
// the same songbooks as the Guitar Pro pieces, with the controls that need a
// score left out.

import { expect, type Page, test } from './fixtures'
import {
  COUNT,
  expectScoreRendered,
  openApp,
  PIECES,
  readManifest,
  sidebar,
  sidebarRow,
  SONGS,
  title,
  toolbar,
  unzipSbk,
} from './helpers'

const [HANDSHAKE, DRUNK, MISALIGNED, DANISH] = SONGS
const TAB = PIECES[0].title

const sheet = (page: Page) => page.getByTestId('chord-sheet')
const expectSong = (page: Page, song: { title: string }) =>
  expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText(song.title)

/** Opens the app, and then the first song of the bundled book. */
async function openFirstSong(page: Page) {
  await openApp(page)
  await sidebarRow(page, HANDSHAKE.title).click()
  await expect(title(page)).toHaveText(HANDSHAKE.title)
  await expectSong(page, HANDSHAKE)
}

/** Serves the bundled book as loose files under /robots/. */
async function hostBook(page: Page, files = unzipSbk()) {
  // By path: the address of a page that links to the book names /robots/ too.
  await page.route((url) => url.pathname.startsWith('/robots/'), (route) => {
    const file = files[new URL(route.request().url()).pathname.replace('/robots/', '')]
    if (file) return route.fulfill({ body: Buffer.from(file) })
    // As the real host does for a path it does not know.
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body>App</body></html>' })
  })
}

test('a song shows its facts, sections, and each chord right above its syllable', async ({ page }) => {
  await openFirstSong(page)
  await expect(sheet(page)).toContainText('The Gradient Descenders')
  await expect(sheet(page)).toContainText('Key G · Capo 2 · 112 bpm')
  await expect(sheet(page).getByRole('heading', { level: 3 })).toHaveText([
    'Intro', 'Verse 1', 'Pre-Chorus', 'Chorus', 'Verse 2', 'Pre-Chorus', 'Chorus', 'Bridge', 'Last Chorus', 'Outro',
  ])
  // {chorus} is written out, chords and all.
  await expect(sheet(page).getByText('hello', { exact: true })).toHaveCount(3)

  const places = await sheet(page).evaluate((el) =>
    [...el.querySelectorAll('[data-chord]')]
      .filter((chord) => chord.nextElementSibling?.textContent)
      .map((chord) => {
        const [above, below] = [chord, chord.nextElementSibling!].map((e) => e.getBoundingClientRect())
        return { shift: Math.abs(above.left - below.left), gap: below.top - above.bottom }
      }),
  )
  expect(places.length).toBeGreaterThan(40)
  expect(Math.max(...places.map((p) => p.shift))).toBeLessThan(1)
  expect(Math.min(...places.map((p) => p.gap))).toBeGreaterThanOrEqual(-0.5)
  expect(Math.max(...places.map((p) => p.gap))).toBeLessThan(2)

  // The words of a line stay level, whether or not they carry a chord.
  const unevenness = await sheet(page).evaluate((el) =>
    [...el.querySelectorAll('section > div')].map((line) => {
      const bottoms = [...line.children].map((word) => word.getBoundingClientRect().bottom)
      return Math.max(...bottoms) - Math.min(...bottoms)
    }),
  )
  expect(unevenness.length).toBeGreaterThan(30)
  expect(Math.max(...unevenness)).toBeLessThan(1)
})

test('text that looks like a tag is shown as written', async ({ page }) => {
  await openFirstSong(page)
  await sidebarRow(page, DRUNK.title).click()
  await expect(sheet(page)).toContainText('<think>just')
  await expect(sheet(page).locator('think')).toHaveCount(0)
  await expect(sheet(page)).not.toContainText('regrettable')
})

test('songs and scores share a songbook, each with its own controls', async ({ page }) => {
  await openFirstSong(page)
  const button = (name: string | RegExp) => toolbar(page).getByRole('button', { name })
  const needScore = [/^Play$/, 'Stop', 'Metronome', 'Loop the piece', 'Layout: Page', /^Tracks/]
  for (const name of needScore) await expect(button(name)).toHaveCount(0)
  await expect(button('Zoom in')).toBeVisible()
  await expect(page.locator('.at-canvas')).toBeHidden()

  await sidebarRow(page, TAB).click()
  await expect(title(page)).toHaveText(TAB)
  await expect(sheet(page)).toHaveCount(0)
  await expectScoreRendered(page)
  for (const name of needScore) await expect(button(name)).toBeVisible()

  await page.keyboard.press('p')
  await expectSong(page, DANISH)
  await expect(sheet(page)).toContainText('køkken')
})

test('opening a song stops the score that was playing, and its shortcuts do nothing', async ({ page }) => {
  await openFirstSong(page)
  await sidebarRow(page, TAB).click()
  await expectScoreRendered(page)
  const play = toolbar(page).getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeEnabled({ timeout: 45_000 })
  await play.click()
  await expect(toolbar(page).getByRole('button', { name: 'Pause' })).toBeVisible()

  await sidebarRow(page, MISALIGNED.title).click()
  await expectSong(page, MISALIGNED)
  for (const key of [' ', 'm', 'r', 'l', 't', 'g', ',']) await page.keyboard.press(key)

  await sidebarRow(page, TAB).click()
  await expect(play).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Layout: Page' })).toBeVisible()
  await expect(toolbar(page).getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'false')
  await expect(toolbar(page).getByRole('button', { name: 'Loop the piece' })).toHaveAttribute('aria-pressed', 'false')
})

test('zoom resizes the song, and paging moves through it without cutting a line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await openFirstSong(page)
  const size = () => sheet(page).locator('article').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const before = await size()
  await page.keyboard.press('+')
  await expect.poll(size).toBeCloseTo(before * 1.1, 1)
  await page.keyboard.press('0')
  await expect.poll(size).toBeCloseTo(before, 1)

  const top = () => sheet(page).evaluate((el) => el.scrollTop)
  /** How far the nearest line start is from the top edge of the view. */
  const offEdge = () =>
    sheet(page).evaluate((el) => {
      const edge = el.getBoundingClientRect().top
      return Math.min(...[...el.querySelectorAll('[data-fold]')].map((l) => Math.abs(l.getBoundingClientRect().top - edge)))
    })
  await page.keyboard.press('PageDown')
  await expect.poll(top).toBeGreaterThan(250)
  await expect.poll(offEdge).toBeLessThan(1.5)
  await page.keyboard.press('End')
  await expect.poll(() => sheet(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2)
  await page.keyboard.press('Home')
  await expect.poll(top).toBe(0)

  // The next song starts at its beginning.
  await page.keyboard.press('PageDown')
  await expect.poll(top).toBeGreaterThan(250)
  await page.keyboard.press('n')
  await expectSong(page, DRUNK)
  await expect.poll(top).toBe(0)
})

test('a hosted song opens by link, and its link names no bar', async ({ page }) => {
  await hostBook(page)
  await page.goto('/p/misaligned?book=/robots/songbook.json')
  await expectSong(page, MISALIGNED)
  const copy = toolbar(page).getByRole('button', { name: 'Copy link' })
  await expect(copy).toHaveAttribute('title', 'Copy link to this song (c)')
  await copy.click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toMatch(/\/p\/misaligned\?book=\/robots\/songbook\.json$/)
})

test('a song that is missing says so, and the next one still opens', async ({ page }) => {
  const { 'songs/misaligned.cho': _, ...rest } = unzipSbk()
  await hostBook(page, rest)
  await page.goto('/p/misaligned?book=/robots/songbook.json')
  await expect(page.getByText('Could not load this song: a web page, not a song')).toBeVisible()
  await page.keyboard.press('n')
  await expectSong(page, DANISH)
  await expect(page.getByText(/Could not load/)).toHaveCount(0)
})

test('an imported song takes its name from the file, and exports as it came', async ({ page }) => {
  const song = Buffer.from(unzipSbk()['songs/slet-mig-fra-din-cache.cho'])
  await openApp(page)
  await page.locator('input[type=file]').setInputFiles({
    name: 'some-file.cho',
    mimeType: 'text/plain',
    buffer: song,
  })
  await expect(title(page)).toHaveText('Slet mig fra din cache')
  await expect(toolbar(page)).toContainText('Robotten Rita · CHO')
  await expect(sheet(page)).toContainText('Omkvæd')
  await expect(sidebar(page).getByText(`${COUNT + 1} of ${COUNT + 1}`)).toBeVisible()

  await page.keyboard.press('e')
  const dialog = page.getByRole('dialog', { name: 'Export songbook' })
  await dialog.getByRole('button', { name: 'All', exact: true }).click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download .sbk' }).click()
  const file = await (await download).path()
  expect(readManifest(file).songs.map((s) => s.url)).toContain('tabs/slet-mig-fra-din-cache.cho')
  expect(Buffer.from(unzipSbk(file)['tabs/slet-mig-fra-din-cache.cho'])).toEqual(song)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('long lines wrap between words, and the menu leaves out what needs a score', async ({ page }) => {
    await hostBook(page)
    await page.goto('/p/drunk-on-tokens?book=/robots/songbook.json')
    await expectSong(page, DRUNK)
    const widths = await sheet(page).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
    expect(widths.scroll).toBeLessThanOrEqual(widths.client)

    const line = sheet(page).locator('[data-fold]').filter({ hasText: 'always, always, always' }).last()
    const rows = await line.evaluate((el) => new Set([...el.children].map((word) => Math.round(word.getBoundingClientRect().top))).size)
    expect(rows).toBeGreaterThan(1)

    await toolbar(page).getByRole('button', { name: 'More' }).click()
    const menu = page.getByRole('dialog')
    await expect(menu.getByRole('button', { name: 'Zoom in' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Copy link to this song' })).toBeVisible()
    await expect(menu.getByRole('button', { name: /Stop|Metronome|Layout|Tracks/ })).toHaveCount(0)
  })
})
