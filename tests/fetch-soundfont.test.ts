// The fetch-soundfont script runs before every dev start and build, so a
// mirror that stops answering must not hold it up, and a mirror that is only
// slow must still be allowed to finish.
//
// The script works on the folders beside itself and knows its mirrors by
// address. Each test therefore runs a copy of it in a folder of its own, with
// a preload that sends its requests to the server below instead.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const SCRIPT = fs.readFileSync(path.join(ROOT, 'scripts/fetch-soundfont.mjs'), 'utf8')
const EXPECTED_BYTES = Number(/EXPECTED_BYTES = ([\d_]+)/.exec(SCRIPT)?.[1].replaceAll('_', ''))

/** How long the script may hear nothing, and the pause the slow mirror makes: well under it. */
const STALL_MS = 800
const PAUSE_MS = 300
const BUNDLED = 'the bundled bank'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-soundfont-'))
const preload = path.join(tmp, 'preload.mjs')
// The script's first address goes to the first mirror named here, its second to the second.
fs.writeFileSync(
  preload,
  `const real = globalThis.fetch
const mirrors = JSON.parse(process.env.TEST_MIRRORS)
const asked = []
globalThis.fetch = (url, init) => {
  if (!asked.includes(String(url))) asked.push(String(url))
  return real(mirrors[asked.indexOf(String(url))], init)
}
`,
)

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const server = http.createServer((request, response) => {
  if (request.url === '/silent') return // takes the request and never answers
  if (request.url === '/stops') {
    // Starts the file and then sends nothing more.
    response.writeHead(200, { 'content-length': String(EXPECTED_BYTES) })
    response.write(Buffer.alloc(1024))
    return
  }
  if (request.url === '/slow') {
    // The whole file, in four parts with a pause before each of the last three:
    // longer in all than the script waits for silence, but never silent that long.
    const part = Buffer.alloc(Math.ceil(EXPECTED_BYTES / 4))
    response.writeHead(200, { 'content-length': String(EXPECTED_BYTES) })
    void (async () => {
      for (let sent = 0; sent < EXPECTED_BYTES; sent += part.length) {
        if (sent > 0) await pause(PAUSE_MS)
        response.write(part.subarray(0, Math.min(part.length, EXPECTED_BYTES - sent)))
      }
      response.end()
    })()
    return
  }
  response.writeHead(404).end('nothing here')
})

beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)))
afterAll(() => {
  server.closeAllConnections()
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** A project folder holding the script and the bank that alphaTab bundles. */
function project(name: string): string {
  const root = path.join(tmp, name)
  const bundled = path.join(root, 'node_modules/@coderline/alphatab/dist/soundfont')
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  fs.mkdirSync(bundled, { recursive: true })
  fs.writeFileSync(path.join(root, 'scripts/fetch-soundfont.mjs'), SCRIPT)
  fs.writeFileSync(path.join(bundled, 'sonivox.sf3'), BUNDLED)
  return root
}

/** Runs the script with its two mirrors at these paths of the server. Killed if it takes ten seconds. */
function run(root: string, first: string, second: string): Promise<{ code: number | null; output: string }> {
  const { port } = server.address() as AddressInfo
  const { VITE_SOUNDFONT_URL: _, ...env } = process.env
  const child = spawn(
    process.execPath,
    ['--import', pathToFileURL(preload).href, path.join(root, 'scripts/fetch-soundfont.mjs')],
    {
      env: {
        ...env,
        SOUNDFONT_STALL_MS: String(STALL_MS),
        TEST_MIRRORS: JSON.stringify([first, second].map((p) => `http://127.0.0.1:${port}${p}`)),
      },
      timeout: 10_000,
    },
  )
  let output = ''
  child.stdout.on('data', (data: Buffer) => (output += data.toString()))
  child.stderr.on('data', (data: Buffer) => (output += data.toString()))
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })))
}

const target = (root: string) => path.join(root, 'public/soundfont/default.sf3')

describe('fetch-soundfont', () => {
  it('gives up on mirrors that go silent, and falls back to the bundled bank', async () => {
    const root = project('silent')
    const { code, output } = await run(root, '/silent', '/stops')
    expect(output.match(/failed — no data for 0\.8 s/g)).toHaveLength(2)
    expect(output).toContain('fell back to the bundled SONiVOX bank')
    expect(code).toBe(0)
    expect(fs.readFileSync(target(root), 'utf8')).toBe(BUNDLED)
  }, 20_000)

  it('keeps a download that is slow but never silent for long', async () => {
    const root = project('slow')
    const { code, output } = await run(root, '/silent', '/slow')
    expect(output).toContain('saved public/soundfont/default.sf3')
    expect(code).toBe(0)
    expect(fs.statSync(target(root)).size).toBe(EXPECTED_BYTES)
  }, 20_000)

  it('still names a mirror that answers with an error', async () => {
    const root = project('gone')
    const { code, output } = await run(root, '/gone', '/gone')
    expect(output.match(/failed — 404 Not Found/g)).toHaveLength(2)
    expect(code).toBe(0)
    expect(fs.readFileSync(target(root), 'utf8')).toBe(BUNDLED)
  }, 20_000)
})
