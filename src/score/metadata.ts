import * as alphaTab from '@coderline/alphatab'
import { fileEncoding } from '@/score/settings'

/**
 * Parse a Guitar Pro file once, on the main thread, for the title and artist
 * it carries. Throws if alphaTab cannot read it, so it doubles as validation:
 * a file that fails here would fail in the viewer too.
 */
export function readScoreMetadata(bytes: ArrayBuffer): { title: string; artist: string } {
  const data = new Uint8Array(bytes)
  const settings = new alphaTab.Settings()
  settings.fillFromJson({ importer: { encoding: fileEncoding(data) } })
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings)
  return { title: score.title.trim(), artist: score.artist.trim() }
}
