// Links to pieces and bars, and the address bar as a permalink.

import { expect, type Page, test } from './fixtures'
import {
  BOOK_URL,
  expectOpenPiece,
  expectScoreRendered,
  openApp,
  PIECES,
  title,
  toolbar,
  unzipSbk,
} from './helpers'

const [ARPEGGIOS, CELLO, PARTITA] = PIECES

test('a /p/<id>?book= link opens that piece in a fresh browser', async ({ page }) => {
  await openApp(page, `/p/${CELLO.id}?book=${BOOK_URL}`)
  await expectOpenPiece(page, CELLO)
})

test('a piece link without ?book= resolves against the loaded songbook', async ({ page }) => {
  await openApp(page, `/p/${PARTITA.id}`)
  await expectOpenPiece(page, PARTITA)
})

test('a link to an unknown piece falls back to the first piece', async ({ page }) => {
  await openApp(page, `/p/no-such-piece?book=${BOOK_URL}`)
  await expectOpenPiece(page, ARPEGGIOS)
})

test('a bar link scrolls the score to that bar and parks the cursor on it', async ({ page }) => {
  await openApp(page, `/p/${PARTITA.id}?book=${BOOK_URL}&bar=40`)
  await expect(title(page)).toHaveText(PARTITA.title)
  // The bar stays in the address bar, so a reload lands on it again.
  await expect(page).toHaveURL(new RegExp(`/p/${PARTITA.id}\\?book=${BOOK_URL}&bar=40$`))
  await expect.poll(() => page.locator('.at-viewport').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(page.locator('.at-wrap')).toHaveAttribute('data-cursor', 'on')
})

test('c copies a link to the current bar and shows it in the address bar', async ({ page }) => {
  await openApp(page)
  await page.keyboard.press('c')
  await expect(toolbar(page).getByRole('button', { name: 'Link copied' })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/p/${ARPEGGIOS.id}\\?book=${BOOK_URL}&bar=1$`))

  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe(page.url())
  // The feedback is momentary.
  await expect(toolbar(page).getByRole('button', { name: 'Copy link' })).toBeVisible()
})

test('a copied link reopens the same bar', async ({ page }) => {
  await openApp(page, `/p/${PARTITA.id}?book=${BOOK_URL}`)
  await page.keyboard.press('End')
  // The scroll is smooth; wait for it to land before reading the top bar.
  await expect
    .poll(() =>
      page
        .locator('.at-viewport')
        .evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    )
    .toBeLessThan(2)
  await page.keyboard.press('c')
  await expect(page).toHaveURL(/&bar=\d+$/)
  const bar = Number(new URL(page.url()).searchParams.get('bar'))
  expect(bar).toBeGreaterThan(1)

  await page.goto(page.url())
  await expectScoreRendered(page)
  await expect.poll(() => page.locator('.at-viewport').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(page).toHaveURL(new RegExp(`/p/${PARTITA.id}\\?book=${BOOK_URL}&bar=${bar}$`))
})

const SLOW_BOOK = '/test-books/slow/songbook.json'
const START_OF_LATE = /\/p\/late\?book=\/test-books\/slow\/songbook\.json&bar=1$/

/**
 * Serves a songbook over the network whose second piece, Late, arrives only
 * when the returned function is called. With `fails` it cannot be fetched.
 */
async function serveSlowBook(page: Page, fails = false) {
  const files = unzipSbk()
  let arrive = () => {}
  const held = new Promise<void>((resolve) => {
    arrive = resolve
  })
  await page.route(`**${SLOW_BOOK}`, (route) =>
    route.fulfill({
      json: {
        songbook: 1,
        name: 'Slow',
        songs: [
          { url: 'tabs/long.gp5', title: 'Long' },
          { url: 'tabs/late.gp5', title: 'Late' },
        ],
      },
    }),
  )
  await page.route('**/test-books/slow/tabs/long.gp5', (route) =>
    route.fulfill({ body: Buffer.from(files[`tabs/${PARTITA.id}.gp5`]) }),
  )
  await page.route('**/test-books/slow/tabs/late.gp5', async (route) => {
    if (fails) return route.fulfill({ status: 404 })
    await held
    return route.fulfill({ body: Buffer.from(files[`tabs/${CELLO.id}.gp5`]) })
  })
  return arrive
}

/** Opens Long in the slow book with the cursor parked on bar 40. */
async function openLongAtBar40(page: Page) {
  await page.goto(`/p/long?book=${SLOW_BOOK}&bar=40`)
  await expectScoreRendered(page)
  await expect(page.locator('.at-wrap')).toHaveAttribute('data-cursor', 'on')
}

test('c while the next piece is still loading links to its start, not to a bar of the piece on screen', async ({ page }) => {
  const arrive = await serveSlowBook(page)
  await openLongAtBar40(page)

  // Late is the open piece at once; the score on screen is still Long.
  await page.keyboard.press('n')
  await expect(title(page)).toHaveText('Late')
  await page.keyboard.press('c')
  await expect(page).toHaveURL(START_OF_LATE)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())

  arrive()
  await expect(page.locator('.at-wrap')).toHaveAttribute('data-cursor', 'off')
})

test('c after the next piece failed to load links to its start too', async ({ page }) => {
  await serveSlowBook(page, true)
  await openLongAtBar40(page)

  await page.keyboard.press('n')
  await expect(page.getByText(/Could not load this piece: 404/)).toBeVisible()
  await page.keyboard.press('c')
  await expect(page).toHaveURL(START_OF_LATE)
})
