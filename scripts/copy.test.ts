/**
 * The copy rule as a test: no en dash anywhere a player or an organizer can read it. Every page and
 * every runtime file of the client, the server, shared code and the games is read as it is (tests
 * are left out, since they name the character to look for it).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const DASH = String.fromCharCode(0x2013)

function files(dir: string, keep: (path: string) => boolean): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    if (statSync(p).isDirectory()) out.push(...files(p, keep))
    else if (keep(p)) out.push(p)
  }
  return out
}

const runtime = (p: string): boolean => /\.(ts|css|html|json)$/.test(p) && !/\.test\.ts$/.test(p)

describe('the copy', () => {
  it('has no en dash on any page or in any runtime text', () => {
    const all = [
      ...files(join(ROOT, 'client'), runtime),
      ...files(join(ROOT, 'server', 'src'), runtime),
      ...files(join(ROOT, 'shared', 'src'), runtime),
      ...files(join(ROOT, 'games'), runtime),
    ]
    expect(all.length).toBeGreaterThan(100)
    const found = all.filter((f) => readFileSync(f, 'utf8').includes(DASH)).map((f) => relative(ROOT, f))
    expect(found).toEqual([])
  })

  it('says how many play in words on the home page', () => {
    const home = readFileSync(join(ROOT, 'client', 'index.html'), 'utf8')
    expect(home).toContain('3 to 8 players')
  })
})
