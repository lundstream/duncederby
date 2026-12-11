/**
 * The boundary between the foundation and the games, as a test:
 * - the foundation's runtime files (shared/src, server/src, client/src and the pages, tests and test
 *   fixtures excepted) never name a game: no game id, no game title, no path into a game's folder;
 * - games never import each other;
 * - a game's browser part never imports its server part (the build refuses it too).
 * Configuration, playlists, fixtures and end-to-end tests may name games; they are not scanned.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { GameFacts } from '../shared/src/game/contract.ts'
import { isServerOnly } from '../client/src/kit/server-only.ts'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const GAMES = join(ROOT, 'games')

function files(dir: string, keep: (path: string) => boolean): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (name === 'node_modules' || name === 'dist') continue
    if (statSync(p).isDirectory()) out.push(...files(p, keep))
    else if (keep(p)) out.push(p)
  }
  return out
}

const isTestFile = (p: string): boolean => /\.test\.ts$/.test(p) || /test-helpers\.ts$/.test(p)
const gameFolders = readdirSync(GAMES).filter((f) => !f.startsWith('_') && !f.startsWith('.') && statSync(join(GAMES, f)).isDirectory())

async function factsOf(folder: string): Promise<GameFacts> {
  const mod = (await import(pathToFileURL(join(GAMES, folder, 'game.ts')).href)) as { facts: GameFacts }
  return mod.facts
}

describe('the foundation and the games', () => {
  it('finds the games', () => {
    expect(gameFolders.length).toBeGreaterThan(0)
  })

  it('never names a game in the foundation runtime', async () => {
    const runtime = [
      ...files(join(ROOT, 'shared', 'src'), (p) => p.endsWith('.ts') && !isTestFile(p)),
      ...files(join(ROOT, 'server', 'src'), (p) => p.endsWith('.ts') && !isTestFile(p)),
      ...files(join(ROOT, 'client', 'src'), (p) => /\.(ts|css)$/.test(p) && !isTestFile(p)),
      ...files(join(ROOT, 'client'), (p) => p.endsWith('.html') && !p.includes(`${join(ROOT, 'client', 'src')}`)),
    ]
    expect(runtime.length).toBeGreaterThan(30)
    const problems: string[] = []
    for (const folder of gameFolders) {
      const f = await factsOf(folder)
      const needles = [f.id, f.title, `games/${folder}`].map((n) => n.toLowerCase())
      for (const file of runtime) {
        const text = readFileSync(file, 'utf8').toLowerCase()
        for (const n of needles) if (text.includes(n)) problems.push(`${relative(ROOT, file)} names "${n}"`)
      }
    }
    expect(problems).toEqual([])
  })

  it('keeps every game to its own folder, the foundation and the profile', () => {
    const problems: string[] = []
    for (const folder of gameFolders) {
      for (const file of files(join(GAMES, folder), (p) => p.endsWith('.ts'))) {
        const text = readFileSync(file, 'utf8')
        for (const m of text.matchAll(/from\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/g)) {
          const spec = m[1] ?? m[2] ?? ''
          if (!spec.startsWith('.')) continue
          const target = resolve(join(file, '..'), spec)
          const inGames = target.startsWith(GAMES)
          if (inGames && !target.startsWith(join(GAMES, folder))) problems.push(`${relative(ROOT, file)} imports another game: ${spec}`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  it("never lets a game's browser part import its server part", () => {
    const problems: string[] = []
    for (const folder of gameFolders) {
      // Everything client.ts reaches through relative imports inside the game's folder.
      const seen = new Set<string>()
      const visit = (file: string): void => {
        if (seen.has(file)) return
        seen.add(file)
        if (isServerOnly(file)) problems.push(`${relative(ROOT, file)} is reached from client.ts`)
        const text = readFileSync(file, 'utf8')
        for (const m of text.matchAll(/from\s+'(\.[^']+)'/g)) {
          const target = resolve(join(file, '..'), m[1] as string)
          if (target.startsWith(join(GAMES, folder)) && target.endsWith('.ts')) visit(target)
        }
      }
      visit(join(GAMES, folder, 'client.ts'))
      expect(seen.size).toBeGreaterThan(1)
    }
    expect(problems).toEqual([])
    // The build's guard recognizes server parts.
    expect(isServerOnly(join(GAMES, 'any-game', 'server.ts'))).toBe(true)
    expect(isServerOnly(join(GAMES, 'any-game', 'puzzles.server.ts'))).toBe(true)
    expect(isServerOnly(join(GAMES, 'any-game', 'client.ts'))).toBe(false)
  })
})
