/**
 * APP_ENV, the only thing that tells dev from play: what it accepts, what dev adds to every page, and
 * that play refuses every developer tool at every way in, whatever the request says about itself.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { C2S, type Reply } from '@duncederby/shared/protocol.ts'
import { afterEach, describe, expect, it } from 'vitest'
import { createRoom, joinViewer, openHost } from '../../scripts/lib/clients.ts'
import { createGameServer, type GameServer } from './app.ts'
import { type AppEnv, appEnvIsUnknown, markDevPage, parseAppEnv, playPage } from './app-env.ts'
import { configFromEnv, DEFAULTS, type ServerConfig } from './config.ts'
import { newSecret } from './control-auth.ts'
import { Room } from './room.ts'
import { harness, token } from './test-helpers.ts'

const ADMIN = 'app-env-test-admin-token'
const ORGANIZER = 'app-env-test-organizer-token'
const CLIENT = fileURLToPath(new URL('../../client/', import.meta.url))
/** Every page the client has. */
const PAGES = readdirSync(CLIENT).filter((f) => f.endsWith('.html'))
const pageOf = (file: string): string => readFileSync(join(CLIENT, file), 'utf8')

let server: GameServer | null = null
const dirs: string[] = []
const sockets: Array<{ socket: { disconnect(): unknown } }> = []
afterEach(async () => {
  for (const s of sockets.splice(0)) s.socket.disconnect()
  await server?.close()
  server = null
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const track = <T extends { socket: { disconnect(): unknown } }>(c: T): T => {
  sockets.push(c)
  return c
}

/** A server with the client's real page files (unbuilt: only the HTML matters here). */
async function start(appEnv: AppEnv, over: Partial<ServerConfig> = {}): Promise<GameServer> {
  const dir = mkdtempSync(join(tmpdir(), 'dd-env-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'))
  for (const p of PAGES) copyFileSync(join(CLIENT, p), join(dir, p))
  server = await createGameServer(
    { ...DEFAULTS, appEnv, port: 0, host: '127.0.0.1', logDir: null, clientDir: dir, adminToken: ADMIN, organizerToken: ORGANIZER, ...over },
    { quiet: true },
  )
  return server
}

async function signIn(url: string, next = '/stats'): Promise<{ cookie: string; location: string | null }> {
  const res = await fetch(`${url}/stats/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: ADMIN, next }),
    redirect: 'manual',
  })
  return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '', location: res.headers.get('location') }
}

/** A request whose path is sent exactly as written: fetch would tidy it up first. */
function raw(s: GameServer, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: s.port, path, headers }, (res) => {
      let body = ''
      res.on('data', (b) => {
        body += b
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

type Route = [file: string, path: string, admin: boolean]
/** Every way to a page: the file it serves, its path, and whether the admin is signed in. */
const BOTH: Route[] = [
  ['index.html', '/', false],
  ['stage.html', '/tv', false],
  ['pair.html', '/pair', false],
  ['pair.html', '/pair/742619', false],
  ['join.html', '/join', false],
  ['stream.html', '/stream', false],
  ['play.html', '/BCDF', false],
  ['stage.html', '/stage/BCDF', false],
  ['control.html', '/control/BCDF', false],
  ['solo.html', '/solo/some-game/1', false],
  ['admin.html', '/stats', false],
  ['stats.html', '/stats', true],
]
const DEV_ONLY: Route[] = [
  ['host.html', '/host', false],
  ['admin.html', '/try', false],
  ['try.html', '/try', true],
  ['admin.html', '/specimen', false],
  ['specimen.html', '/specimen', true],
]

describe('APP_ENV', () => {
  it('is dev only when it says dev: unset and anything not understood are play', () => {
    expect(parseAppEnv(' dev ')).toBe('dev')
    for (const v of [undefined, '', ' ', 'play', 'Dev', 'DEV', 'prod', 'production', 'true', '1', 'dev play']) expect(parseAppEnv(v)).toBe('play')
    for (const v of ['Dev', 'prod', '1']) expect(appEnvIsUnknown(v)).toBe(true)
    for (const v of [undefined, '', 'dev', 'play ']) expect(appEnvIsUnknown(v)).toBe(false)
    expect(configFromEnv({}, null).appEnv).toBe('play')
    expect(configFromEnv({ APP_ENV: 'development' }, null).appEnv).toBe('play')
    // The address never decides, in either direction.
    expect(configFromEnv({ APP_ENV: 'dev', PUBLIC_URL: 'https://play.example.com' }, null).appEnv).toBe('dev')
    expect(configFromEnv({ PUBLIC_URL: 'https://dev.example.com' }, null).appEnv).toBe('play')
  })

  it('never marks a page it cannot mark in silence, and never leaves half a dev block on play', () => {
    expect(markDevPage('<!doctype html>\n<html lang="en"><body></body></html>')).toContain('<html data-env="dev" lang="en">')
    expect(() => markDevPage('<p>no root</p>')).toThrow('no <html> element')
    expect(playPage('a\n  <!-- dev:start -->\n  <p>x</p>\n  <!-- dev:end -->\nb <!-- dev:start -->y<!-- dev:end -->c')).toBe('a\nbc')
    expect(() => playPage('a <!-- dev:start --> b')).toThrow('without its other end')
  })

  it('covers every page the client has', () => {
    expect(new Set([...BOTH, ...DEV_ONLY].map(([file]) => file))).toEqual(new Set(PAGES))
  })

  it('dev: /health says so, every page carries the marker, every answer asks search engines to stay away', async () => {
    const s = await start('dev')
    const health = await fetch(`${s.url}/health`)
    expect(await health.json()).toMatchObject({ status: 'ok', environment: 'dev', rooms: 0, players: 0 })
    expect(health.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    const { cookie } = await signIn(s.url)
    for (const [file, path, admin] of [...BOTH, ...DEV_ONLY]) {
      const res = await fetch(`${s.url}${path}`, { headers: admin ? { cookie } : {} })
      const html = await res.text()
      expect([path, admin, res.headers.get('content-type'), res.headers.get('x-robots-tag')]).toEqual([
        path,
        admin,
        'text/html; charset=utf-8',
        'noindex, nofollow',
      ])
      // The same file with the one attribute added, under the same policy.
      expect(html.replace(' data-env="dev"', '')).toBe(pageOf(file))
      expect(html).toMatch(/<html data-env="dev"/)
      expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect((await fetch(`${s.url}/api/games`)).headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(await signIn(s.url, '/specimen')).toMatchObject({ location: '/specimen' })
  })

  it('play: /health says no more than a deploy needs, and no page has the marker or a developer part', async () => {
    const s = await start('play')
    const health = await fetch(`${s.url}/health`)
    const body = (await health.json()) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['commit', 'environment', 'rooms', 'status'])
    expect(body).toMatchObject({ status: 'ok', environment: 'play', rooms: 0 })
    expect(health.headers.get('x-robots-tag')).toBeNull()
    const { cookie } = await signIn(s.url)
    for (const [file, path, admin] of BOTH) {
      const res = await fetch(`${s.url}${path}`, { headers: admin ? { cookie } : {} })
      const html = await res.text()
      expect(res.headers.get('x-robots-tag')).toBeNull()
      expect(html).toBe(playPage(pageOf(file)))
      expect(html).not.toContain('data-env')
      expect(html).not.toMatch(/rehearsal|measured|test bots?|\/try\b|seed/i)
    }
    // /host is the Stream setup there, not the raw one.
    expect(await (await fetch(`${s.url}/host`)).text()).toBe(playPage(pageOf('stream.html')))
  })
})

/** Servers whose name says the opposite of APP_ENV. */
const MISLEADING = { play: 'https://dev.example.com', dev: 'https://play.example.com' } as const

describe('play, under a name that says dev', () => {
  const start_ = () => start('play', { publicUrl: MISLEADING.play, allowTestClock: true })
  const post = (s: GameServer, path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${s.url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('has none of the developer pages, by route or by file name, signed in or not, whatever the request claims', async () => {
    const s = await start_()
    const admin = { Authorization: `Bearer ${ADMIN}` }
    const claims = { Host: 'dev.example.com', 'X-Forwarded-Host': 'dev.example.com', 'X-App-Env': 'dev', Cookie: 'env=dev' }
    for (const path of [
      '/try',
      '/try?env=dev&dev=1',
      '/specimen',
      '/try.html',
      '/host.html',
      '/specimen.html',
      '/stats.html',
      '/index.html',
      '/try%2Ehtml',
      '/TRY.HTML',
      '/./try.html',
      '/x/../try.html',
      '//try.html',
      '/%2Ftry.html',
      '/assets/../try.html',
      '/assets/..%2ftry.html',
    ]) {
      for (const headers of [{}, admin, { ...admin, ...claims }]) {
        const res = await raw(s, path, headers)
        expect([path, res.status >= 400]).toEqual([path, true])
        expect(res.body).not.toMatch(/<html/i)
      }
    }
    // Asking with the word in the address changes nothing about the pages it does have.
    expect((await raw(s, '/?env=dev', claims)).body).toBe(playPage(pageOf('index.html')))
  })

  it('has none of the developer APIs, with the admin token too', async () => {
    const s = await start_()
    const admin = { Authorization: `Bearer ${ADMIN}` }
    expect((await fetch(`${s.url}/api/admin/games`, { headers: admin })).status).toBe(404)
    const game = s.games.list()[0]?.facts.id
    for (const [path, body] of [
      ['/api/admin/visibility', { game, visible: false }],
      ['/api/admin/try/solo', { game, seed: 1 }],
      ['/api/admin/try/room', { game, seed: 1 }],
      ['/api/admin/clock', { days: 1 }],
    ] as const)
      expect([path, (await post(s, path, body, admin)).status]).toEqual([path, 404])
    // The statistics are on both, behind the same token.
    expect((await fetch(`${s.url}/api/stats`, { headers: admin })).status).toBe(200)
    expect((await fetch(`${s.url}/api/stats`)).status).toBe(401)
    expect((await fetch(`${s.url}/api/log`, { headers: admin })).status).toBe(200)
  })

  it('creates an ordinary Stream room and refuses room types, playlists, games and the raw Party', async () => {
    const s = await start_()
    for (const extra of [
      { mode: 'rehearsal' },
      { mode: 'Rehearsal' },
      { playlist: ['half-baked'] },
      { playlist: undefined, game: 'half-baked' },
      { preset: 'party' },
      { mode: 'measured', preset: 'party', names: true },
      { mode: 'rehearsal', preset: 'stream', playlist: ['judge-rule'] },
    ]) {
      const res = await post(s, '/api/rooms', { organizerToken: ORGANIZER, ...extra })
      const text = await res.text()
      expect([JSON.stringify(extra), res.status]).toEqual([JSON.stringify(extra), 403])
      expect(text).not.toMatch(/rehearsal|measured/i)
    }
    expect(s.registry.count).toBe(0)
    const ok = await post(s, '/api/rooms', { organizerToken: ORGANIZER, names: false })
    expect(ok.status).toBe(201)
    const made = (await ok.json()) as { room: string; secret: string }
    expect(s.registry.get(made.room)).toMatchObject({ mode: 'measured', preset: 'stream', format: 'elimination', trial: null, party: null })
  })

  it('lets no test bot in by either way, and has no replay', async () => {
    const s = await start_()
    const made = await createRoom(s.url, ORGANIZER, 'measured')
    const host = track(await openHost(s.url, made.room, { secret: made.secret }, { transports: ['websocket'] }))
    await expect(joinViewer(s.url, made.room, token(1), { transports: ['websocket'], bot: true })).rejects.toMatchObject({ code: 'measured-room' })
    for (const [event, payload] of [
      [C2S.addBots, { count: 1 }],
      [C2S.tryAgain, { game: 'g' }],
    ] as const)
      expect(await host.send(event, payload)).toEqual({ ok: false, error: 'not-offered' } satisfies Reply)
    expect(s.registry.get(made.room)?.size).toBe(1)
    // Not even for code inside the server.
    expect(() => s.registry.create('rehearsal', { preset: 'stream', playlist: ['half-baked'] })).toThrow()
    expect(() => s.registry.create('measured', { preset: 'party', playlist: ['half-baked'] })).toThrow()
    expect(s.registry.count).toBe(1)
  })
})

describe('dev, under a name that says play', () => {
  it('has the developer tools, each behind the token it had', async () => {
    const s = await start('dev', { publicUrl: MISLEADING.dev, allowTestClock: true })
    const admin = { Authorization: `Bearer ${ADMIN}` }
    expect((await fetch(`${s.url}/try`)).status).toBe(401)
    expect((await fetch(`${s.url}/specimen`)).status).toBe(401)
    for (const path of ['/try', '/specimen', '/host']) expect((await fetch(`${s.url}${path}`, { headers: admin })).status).toBe(200)
    expect((await fetch(`${s.url}/api/admin/games`)).status).toBe(401)
    expect((await fetch(`${s.url}/api/admin/games`, { headers: admin })).status).toBe(200)
    const clock = await fetch(`${s.url}/api/admin/clock`, {
      method: 'POST',
      headers: { ...admin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ days: 0 }),
    })
    expect(clock.status).toBe(200)
    const made = await createRoom(s.url, ORGANIZER, 'rehearsal', { preset: 'party', playlist: ['half-baked', 'half-baked'] })
    const host = track(await openHost(s.url, made.room, { secret: made.secret }, { transports: ['websocket'] }))
    expect(await host.send(C2S.addBots, { count: 2 })).toMatchObject({ ok: true, added: 2 })
    track(await joinViewer(s.url, made.room, token(1), { transports: ['websocket'], bot: true }))
    expect(s.registry.get(made.room)?.size).toBe(4)
    // File names stay closed on dev too.
    for (const path of ['/try.html', '/./try.html', '/%2Ftry.html']) expect((await raw(s, path, admin)).status).toBeGreaterThanOrEqual(400)
  })
})

describe('a room on a server without developer tools', () => {
  it('is an ordinary one: the other kinds cannot be made, and bots do not get in', () => {
    const h = harness({ devTools: false })
    const base = { controlSecret: newSecret(), playlist: ['half-baked'] }
    expect(() => new Room('BCDF', h.deps, { ...base, mode: 'rehearsal' })).toThrow()
    expect(() => new Room('BCDF', h.deps, { ...base, mode: 'rehearsal', trial: { seed: 1 } })).toThrow()
    expect(() => new Room('BCDF', h.deps, { ...base, mode: 'measured', preset: 'party' })).toThrow()
    const room = new Room('BCDF', h.deps, { ...base, mode: 'measured' })
    expect(room.join(token(1), 10, { bot: true })).toMatchObject({ ok: false })
    expect(room.addServerBots(1, 10)).toMatchObject({ ok: false })
    const party = new Room('CDFG', h.deps, { ...base, mode: 'measured', preset: 'party', party: { pack: 'P', grant: 'g', min: 3, max: 8 } })
    expect(party.addServerBots(1, 10)).toMatchObject({ ok: false })
    expect(party.snapshotFor(party.host.id).party?.hosting?.testBots).toBeNull()
  })
})
