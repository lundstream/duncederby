/** APP_ENV: what it accepts, what dev adds to every page and answer, and that play adds nothing. */
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { createGameServer, type GameServer } from './app.ts'
import { type AppEnv, markDevPage, parseAppEnv } from './app-env.ts'
import { configFromEnv, DEFAULTS } from './config.ts'

const ADMIN = 'app-env-test-admin-token'
const CLIENT = fileURLToPath(new URL('../../client/', import.meta.url))
/** Every page the client has. */
const PAGES = readdirSync(CLIENT).filter((f) => f.endsWith('.html'))

let server: GameServer | null = null
const dirs: string[] = []
afterEach(async () => {
  await server?.close()
  server = null
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** A server with the client's real page files (unbuilt: only the HTML matters here). */
async function start(appEnv: AppEnv): Promise<GameServer> {
  const dir = mkdtempSync(join(tmpdir(), 'dd-env-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'))
  for (const p of PAGES) copyFileSync(join(CLIENT, p), join(dir, p))
  server = await createGameServer({ ...DEFAULTS, appEnv, port: 0, host: '127.0.0.1', logDir: null, clientDir: dir, adminToken: ADMIN }, { quiet: true })
  return server
}

async function signIn(url: string): Promise<string> {
  const res = await fetch(`${url}/stats/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: ADMIN }),
    redirect: 'manual',
  })
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

/** Every way to a page: the file it serves, its path, and whether the admin is signed in. */
const ROUTES: Array<[file: string, path: string, admin: boolean]> = [
  ['index.html', '/', false],
  ['host.html', '/host', false],
  ['specimen.html', '/specimen', false],
  ['play.html', '/BCDF', false],
  ['stage.html', '/stage/BCDF', false],
  ['control.html', '/control/BCDF', false],
  ['solo.html', '/solo/some-game/1', false],
  ['admin.html', '/stats', false],
  ['admin.html', '/try', false],
  ['stats.html', '/stats', true],
  ['try.html', '/try', true],
]

describe('APP_ENV', () => {
  it('is dev or play, play when unset, and anything else stops the start', () => {
    expect(parseAppEnv(undefined)).toBe('play')
    expect(parseAppEnv('')).toBe('play')
    expect(parseAppEnv('play')).toBe('play')
    expect(parseAppEnv(' dev ')).toBe('dev')
    for (const v of ['Dev', 'prod', 'production', 'true']) expect(() => parseAppEnv(v)).toThrow('APP_ENV must be dev or play')
    expect(configFromEnv({}, null).appEnv).toBe('play')
    expect(configFromEnv({ APP_ENV: 'dev', PUBLIC_URL: 'https://play.example.com' }, null).appEnv).toBe('dev')
  })

  it('never marks a page it cannot mark in silence', () => {
    expect(markDevPage('<!doctype html>\n<html lang="en"><body></body></html>')).toContain('<html data-env="dev" lang="en">')
    expect(() => markDevPage('<p>no root</p>')).toThrow('no <html> element')
  })

  it('covers every page the client has', () => {
    expect(new Set(ROUTES.map(([file]) => file))).toEqual(new Set(PAGES))
  })

  it('dev: /health says so, every page carries the marker, every answer asks search engines to stay away', async () => {
    const s = await start('dev')
    const health = await fetch(`${s.url}/health`)
    expect(await health.json()).toMatchObject({ status: 'ok', environment: 'dev', rooms: 0 })
    expect(health.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    const cookie = await signIn(s.url)
    for (const [file, path, admin] of ROUTES) {
      const res = await fetch(`${s.url}${path}`, { headers: admin ? { cookie } : {} })
      const html = await res.text()
      expect([path, admin, res.headers.get('content-type'), res.headers.get('x-robots-tag')]).toEqual([
        path,
        admin,
        'text/html; charset=utf-8',
        'noindex, nofollow',
      ])
      // The same file with the one attribute added, under the same policy.
      expect(html.replace(' data-env="dev"', '')).toBe(readFileSync(join(CLIENT, file), 'utf8'))
      expect(html).toMatch(/<html data-env="dev"/)
      expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect((await fetch(`${s.url}/api/games`)).headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('play: /health says so, and neither the marker nor the header appears anywhere', async () => {
    const s = await start('play')
    const health = await fetch(`${s.url}/health`)
    expect(await health.json()).toMatchObject({ status: 'ok', environment: 'play' })
    expect(health.headers.get('x-robots-tag')).toBeNull()
    const cookie = await signIn(s.url)
    for (const [file, path, admin] of ROUTES) {
      const res = await fetch(`${s.url}${path}`, { headers: admin ? { cookie } : {} })
      expect(await res.text()).toBe(readFileSync(join(CLIENT, file), 'utf8'))
      expect(res.headers.get('x-robots-tag')).toBeNull()
    }
  })

  it('switches no feature: the same rooms, games and Try page in both', async () => {
    for (const env of ['dev', 'play'] as const) {
      const s = await start(env)
      const games = (await (await fetch(`${s.url}/api/games`)).json()) as { games: unknown[] }
      expect(games.games.length).toBeGreaterThan(0)
      expect((await fetch(`${s.url}/try`, { headers: { cookie: await signIn(s.url) } })).status).toBe(200)
      await s.close()
    }
    server = null
  })
})
