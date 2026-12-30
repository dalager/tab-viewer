/**
 * Finding the collection a web page points at. A page names its collection
 * the way a page names its feed:
 *
 *   <link rel="alternate" type="application/vnd.tabviewer.collection+json"
 *         href="songbooks/collection.json">
 *
 * so the page's own address can be handed out as the collection's.
 */

import { COLLECTION_TYPE } from '@/lib/collection'

const SELECTOR = `link[rel~="alternate" i][type="${COLLECTION_TYPE}" i][href]`

/** The link's target against the page, or null when it is not an http(s) URL. */
function target(link: Element, page: URL): URL | null {
  try {
    const url = new URL(link.getAttribute('href') as string, page)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/**
 * The document's base URI: the page's own address, moved by its first
 * <base href> the way a browser moves it, wherever in the page that element
 * is. An href that cannot be read, or that takes no relative address (a
 * data: one, say), leaves the page as it stands.
 */
function baseUri(doc: Document, page: URL): URL {
  const href = doc.querySelector('base[href]')?.getAttribute('href')
  if (!href) return page
  try {
    const base = new URL(href, page)
    new URL('c', base) // throws when the base takes no relative URL, as a data: address
    return base
  } catch {
    return page
  }
}

/** The first collection a page's HTML names, resolved against the page's base URI; null when it names none. */
export function discoverCollection(html: string, page: URL): URL | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const base = baseUri(doc, page)
  for (const link of doc.querySelectorAll(SELECTOR)) {
    const url = target(link, base)
    if (url) return url
  }
  return null
}
