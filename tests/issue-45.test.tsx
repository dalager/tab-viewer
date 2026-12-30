// @vitest-environment jsdom
// Issue #45 guard: a page's <link rel="alternate"> collection href resolves
// against the document's base URI, which its first <base href> moves, not
// against the page's own URL. A page that relocates its resources with
// <base> must have the collection it points at found and fetched at the
// address the browser would use.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchCollection } from '@/lib/collectionClient'
import { discoverCollection } from '@/lib/discover'

const PAGE = new URL('https://example.com/books/index.html')

/** The page from the issue: <base> relocates resources, the link names a relative collection. */
const HTML_WITH_BASE = `<!doctype html><html><head>
<base href="https://cdn.example/dir/">
<title>Library</title>
<link rel="alternate" type="application/vnd.tabviewer.collection+json" href="c.json">
</head><body>Welcome</body></html>`

/** What the page names, the way a browser resolves the link against the base. */
const EXPECTED = 'https://cdn.example/dir/c.json'
/** What resolving against the page alone would give: the bug's address. */
const WRONG = 'https://example.com/books/c.json'

const COLLECTION = { collection: 1, name: 'CDN collection', books: [] }

/** The same page with its <base href> taken out. */
const HTML_WITHOUT_BASE = HTML_WITH_BASE.replace(/<base [^>]*>\n/, '')

describe('a collection link on a page with a <base href> (#45)', () => {
  it('resolves the link against the base, not the page URL', () => {
    expect(discoverCollection(HTML_WITH_BASE, PAGE)?.href).toBe(EXPECTED)
  })

  it('resolves a relative <base href> against the page URL', () => {
    const html = HTML_WITH_BASE.replace('https://cdn.example/dir/', '../shared/')
    expect(discoverCollection(html, PAGE)?.href).toBe('https://example.com/shared/c.json')
  })

  it('leaves a page without a <base href> resolved against the page itself', () => {
    expect(discoverCollection(HTML_WITHOUT_BASE, PAGE)?.href).toBe(WRONG)
  })

  it('follows a <base href> in the body, as a browser does', () => {
    const html = HTML_WITHOUT_BASE.replace('<body>', '<body><base href="https://cdn.example/dir/">')
    expect(discoverCollection(html, PAGE)?.href).toBe(EXPECTED)
  })

  it('follows the first <base> that has an href, past one that has none', () => {
    const html = HTML_WITH_BASE.replace('<base ', '<base target="_blank">\n<base ')
    expect(discoverCollection(html, PAGE)?.href).toBe(EXPECTED)
  })

  it('follows the first of two <base href>', () => {
    const html = HTML_WITH_BASE.replace('<title>', '<base href="https://other.example/">\n<title>')
    expect(discoverCollection(html, PAGE)?.href).toBe(EXPECTED)
  })

  it('stays with the page when the <base href> takes no relative address', () => {
    const html = HTML_WITH_BASE.replace('https://cdn.example/dir/', 'data:text/plain,x')
    expect(discoverCollection(html, PAGE)?.href).toBe(WRONG)
  })

  it('fetches the collection the page points at, not one beside the page', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = String(input)
      requested.push(url)
      if (url === PAGE.href) return new Response(HTML_WITH_BASE)
      if (url === EXPECTED) return new Response(JSON.stringify(COLLECTION))
      return new Response(null, { status: 404, statusText: 'Not Found' })
    })
    const result = await fetchCollection(PAGE)
    if (result.status === 'error') expect.unreachable(result.error)
    expect(result.collection.name).toBe('CDN collection')
    expect(requested).toEqual([PAGE.href, EXPECTED])
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})
