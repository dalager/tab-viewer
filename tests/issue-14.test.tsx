// @vitest-environment jsdom
// Issue #14 guard: a file's text is read with the encoding its format uses.
// GP3 to GP5 files store Windows-1252. A .gp and a .gpx hold UTF-8 XML, the
// first in a zip and the second in a container of its own. The reader of
// import metadata and the viewer must both get this right.

import fs from 'node:fs'
import path from 'node:path'
import * as alphaTab from '@coderline/alphatab'
import { act, cleanup, renderHook } from '@testing-library/react'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAlphaTab } from '@/hooks/useAlphaTab'
import { readScoreMetadata } from '@/score/metadata'
import { fileEncoding } from '@/score/settings'

/** The encoding alphaTab was set to at each load, in order. */
const loads = vi.hoisted(() => ({ encodings: [] as string[] }))

vi.mock('@coderline/alphatab', async (importOriginal) => {
  const event = () => ({ on: () => {}, off: () => {} })
  class AlphaTabApi {
    scoreLoaded = event()
    renderFinished = event()
    postRenderFinished = event()
    error = event()
    playerReady = event()
    playerStateChanged = event()
    playerPositionChanged = event()
    playedBeatChanged = event()
    beatMouseDown = event()
    playbackRangeChanged = event()
    settings = { importer: { encoding: 'windows-1252' } }
    load() {
      loads.encodings.push(this.settings.importer.encoding)
    }
    destroy() {}
  }
  return { ...(await importOriginal<object>()), AlphaTabApi }
})

afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
  loads.encodings.length = 0
})

const TITLE = 'Café Ñu «Sol»'
const ARTIST = 'Sebastián Yatra'

/** A real Guitar Pro 5 file from the bundled book. */
function bundled(name: string): Uint8Array<ArrayBuffer> {
  const sbk = path.resolve(import.meta.dirname, '../songbooks/bach-for-guitar.sbk')
  return new Uint8Array(unzipSync(new Uint8Array(fs.readFileSync(sbk)))[`tabs/${name}`])
}

/** A bundled piece under another title, as Guitar Pro 7 and later save it: a zip holding UTF-8 XML. */
function gp7(): Uint8Array<ArrayBuffer> {
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bundled('arpeggios.gp5'))
  score.title = TITLE
  score.artist = ARTIST
  return new Uint8Array(new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings()))
}

/**
 * The same XML in a Guitar Pro 6 container, which is not a zip: the header, an
 * empty sector, a sector that names the file and its data sectors, then the
 * data. Guitar Pro compresses this (BCFZ); alphaTab reads it either way.
 */
function gp6(): Uint8Array<ArrayBuffer> {
  const SECTOR = 4096
  const gpif = unzipSync(gp7())['Content/score.gpif']
  const dataSectors = Math.ceil(gpif.length / SECTOR)
  const body = new Uint8Array(SECTOR * (2 + dataSectors))
  const view = new DataView(body.buffer)
  view.setInt32(SECTOR, 2, true)
  body.set(new TextEncoder().encode('score.gpif'), SECTOR + 4)
  view.setInt32(SECTOR + 140, gpif.length, true)
  for (let i = 0; i < dataSectors; i++) view.setInt32(SECTOR + 148 + 4 * i, 2 + i, true)
  body.set(gpif, 2 * SECTOR)
  const file = new Uint8Array(4 + body.length)
  file.set(new TextEncoder().encode('BCFS'))
  file.set(body, 4)
  return file
}

/** A GP5 file whose title holds an é the way Windows-1252 stores it: the one byte 0xE9. */
function gp5WithAccent(): Uint8Array<ArrayBuffer> {
  const bytes = bundled('my-jazz-lick.gp5')
  const title = new TextEncoder().encode('MyJazzLick')
  const at = bytes.findIndex((_, i) => title.every((byte, j) => bytes[i + j] === byte))
  bytes[at + 7] = 0xe9
  return bytes
}

describe('the encoding a file is read with (#14)', () => {
  it('is Windows-1252 for GP3 to GP5 and UTF-8 for the newer formats', () => {
    expect(fileEncoding(bundled('arpeggios.gp5'))).toBe('windows-1252')
    expect(fileEncoding(gp7())).toBe('utf-8')
    expect(fileEncoding(gp6())).toBe('utf-8')
  })

  it('is UTF-8 for a file too short to tell', () => {
    expect(fileEncoding(new Uint8Array())).toBe('utf-8')
    expect(fileEncoding(new TextEncoder().encode('FICHIER'))).toBe('utf-8')
  })
})

describe('reading the title and artist of an import (#14)', () => {
  it('reads a .gp as the UTF-8 it holds', () => {
    expect(readScoreMetadata(gp7().buffer)).toEqual({ title: TITLE, artist: ARTIST })
  })

  it('reads a .gpx as the UTF-8 it holds, though it is not a zip', () => {
    expect(readScoreMetadata(gp6().buffer)).toEqual({ title: TITLE, artist: ARTIST })
  })

  it('still reads a GP5 file as Windows-1252', () => {
    expect(readScoreMetadata(gp5WithAccent().buffer)).toEqual({ title: 'MyJazzLéck', artist: '' })
  })
})

describe('the viewer (#14)', () => {
  it('gives alphaTab the encoding of each file it loads', async () => {
    const files: Record<string, Uint8Array<ArrayBuffer>> = {
      '/tabs/new.gp': gp7(),
      '/tabs/old.gp5': bundled('arpeggios.gp5'),
      '/tabs/six.gpx': gp6(),
    }
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(new Response(files[url]))))
    const containerRef = { current: document.createElement('div') }
    const viewportRef = { current: document.createElement('div') }
    const { result } = renderHook(() => useAlphaTab(containerRef, viewportRef))

    for (const url of Object.keys(files)) {
      await act(async () => {
        await result.current.loadFile(url)
      })
    }
    expect(loads.encodings).toEqual(['utf-8', 'windows-1252', 'utf-8'])
  })
})
