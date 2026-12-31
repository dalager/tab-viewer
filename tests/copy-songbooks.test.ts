// The copy-songbooks script publishes what lies in songbooks/. It works on the
// folders beside itself, so each test runs a copy of it in a folder of its own.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-songbooks-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** A project folder holding the script and these files in songbooks/. */
function project(name: string, files: string[]): string {
  const root = path.join(tmp, name)
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(root, 'songbooks'))
  fs.copyFileSync(path.join(ROOT, 'scripts/copy-songbooks.mjs'), path.join(root, 'scripts/copy-songbooks.mjs'))
  for (const file of files) fs.writeFileSync(path.join(root, 'songbooks', file), `the bytes of ${file}`)
  return root
}

const run = (root: string) =>
  execFileSync(process.execPath, [path.join(root, 'scripts/copy-songbooks.mjs')], { encoding: 'utf8', stdio: 'pipe' })
const published = (root: string) => fs.readdirSync(path.join(root, 'public/songbooks')).sort()

describe('copy-songbooks', () => {
  it('publishes every songbook, whatever the case of its .sbk ending, and nothing else', () => {
    const root = project('mixed', ['bach.sbk', 'My-Song.SBK', 'Etudes.Sbk', 'notes.txt', 'old.sbk.bak'])
    run(root)
    expect(published(root)).toEqual(['Etudes.Sbk', 'My-Song.SBK', 'bach.sbk'])
    expect(fs.readFileSync(path.join(root, 'public/songbooks/My-Song.SBK'), 'utf8')).toBe('the bytes of My-Song.SBK')
  })

  it('publishes a book that is alone and ends in .SBK', () => {
    const root = project('capitals only', ['ONLY.SBK'])
    run(root)
    expect(published(root)).toEqual(['ONLY.SBK'])
  })

  it('drops a book that is no longer in songbooks/', () => {
    const root = project('renamed', ['new.sbk'])
    fs.mkdirSync(path.join(root, 'public/songbooks'), { recursive: true })
    fs.writeFileSync(path.join(root, 'public/songbooks/old.sbk'), 'left over')
    run(root)
    expect(published(root)).toEqual(['new.sbk'])
  })

  it('refuses a folder with no songbooks', () => {
    const root = project('none', ['notes.txt'])
    expect(() => run(root)).toThrow(/no \.sbk files/)
  })
})
