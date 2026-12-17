/**
 * Packs: ready-made parties, so that nobody builds a playlist to start one. They are content, not
 * code: `games/packs.json` names the games, the server checks them against the games it has. A pack
 * with a game that is not here, or cannot be played for points, is left out with a warning.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GameRegistry } from './games.ts'

export interface Pack {
  id: string
  title: string
  playlist: readonly string[]
}

/** What a phone and a TV are told about a pack. */
export interface PackView {
  title: string
  rounds: number
  /** "First Game × 3", or "First Game × 2, Other Game". */
  description: string
}

export const PACKS_FILE_NAME = 'packs.json'

const isPack = (v: unknown): v is Pack => {
  const p = v as Partial<Pack> | null
  return (
    typeof p === 'object' &&
    p !== null &&
    typeof p.id === 'string' &&
    typeof p.title === 'string' &&
    Array.isArray(p.playlist) &&
    p.playlist.length > 0 &&
    p.playlist.length <= 20 &&
    p.playlist.every((g) => typeof g === 'string')
  )
}

export function loadPacks(games: GameRegistry, options: { quiet?: boolean } = {}): Pack[] {
  const file = join(games.dir, PACKS_FILE_NAME)
  if (!existsSync(file)) return []
  const list = JSON.parse(readFileSync(file, 'utf8')) as unknown
  if (!Array.isArray(list)) throw new Error(`${PACKS_FILE_NAME} must hold a list of packs.`)
  return list.filter((p): p is Pack => {
    const fits = isPack(p) && p.playlist.every((id) => games.get(id)?.facts.modes.includes('room') && games.get(id)?.facts.formats.includes('points'))
    if (!fits && !options.quiet) console.warn(`[packs] a pack in ${PACKS_FILE_NAME} names a game this server cannot play for points: left out`)
    return fits
  })
}

export function packView(pack: Pack, games: GameRegistry): PackView {
  const parts: Array<{ title: string; n: number }> = []
  for (const id of pack.playlist) {
    const title = games.get(id)?.facts.title ?? id
    const last = parts.at(-1)
    if (last?.title === title) last.n++
    else parts.push({ title, n: 1 })
  }
  return { title: pack.title, rounds: pack.playlist.length, description: parts.map((p) => (p.n > 1 ? `${p.title} × ${p.n}` : p.title)).join(', ') }
}
