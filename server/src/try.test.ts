/**
 * The Try page's routes and the visibility setting, through the real HTTP server and the three real
 * games (fixtures may name games): admin only, hidden games, solo Try from a step or a seed, a Try
 * room with server-run bots, what hiding stops and what it keeps, the stored setting, and the
 * history of a game whose folder is gone.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import halfBaked from '../../games/half-baked/server.ts'
import judge from '../../games/judge-rule/server.ts'
import think from '../../games/think-alike/server.ts'
import { type GameServer, createGameServer } from './app.ts'
import { DEFAULTS } from './config.ts'
import { DEFAULT_GAMES_DIR, type GameRegistry, registryOf } from './games.ts'
import { VISIBILITY_FILE_NAME, Visibility } from './visibility.ts'

const ADMIN = 'admin-token-for-the-try-tests'
const ORGANIZER = 'organizer-token-for-the-try-tests'
const ALL: Array<[string, unknown]> = [
  ['half-baked', halfBaked],
  ['judge-rule', judge],
  ['think-alike', think],
]
const registry = (ids = ALL.map(([id]) => id)): GameRegistry =>
  registryOf(DEFAULT_GAMES_DIR, new Map(ALL.filter(([id]) => ids.includes(id)) as Array<[string, never]>))

const servers: GameServer[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

async function start(o: { logDir?: string | null; games?: GameRegistry } = {}): Promise<GameServer> {
  const s = await createGameServer(
    { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: o.logDir ?? null, adminToken: ADMIN, organizerToken: ORGANIZER },
    { quiet: true, games: o.games ?? registry() },
  )
  servers.push(s)
  return s
}

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'duncederby-try-'))
  dirs.push(d)
  return d
}

type Body = Record<string, unknown> & { view?: Record<string, unknown> }

async function call(s: GameServer, method: 'GET' | 'POST', url: string, o: { body?: unknown; admin?: boolean; player?: string } = {}) {
  const r = await s.app.inject({
    method,
    url,
    headers: { ...(o.admin === false ? {} : { authorization: `Bearer ${ADMIN}` }), ...(o.player ? { 'x-solo-player': o.player } : {}) },
    ...(o.body !== undefined ? { payload: o.body as Record<string, unknown> } : {}),
  })
  return { status: r.statusCode, body: r.json() as Body }
}

describe('the Try routes', () => {
  it('need the admin token', async () => {
    const s = await start()
    for (const [method, url] of [
      ['GET', '/api/admin/games'],
      ['POST', '/api/admin/visibility'],
      ['POST', '/api/admin/try/solo'],
      ['POST', '/api/admin/try/room'],
    ] as const) {
      expect((await call(s, method, url, { admin: false, body: method === 'POST' ? {} : undefined })).status).toBe(401)
    }
  })

  it('list every game with its visibility, and a hidden one stays there', async () => {
    const s = await start()
    expect((await call(s, 'POST', '/api/admin/visibility', { body: { game: 'judge-rule', visible: false } })).status).toBe(200)
    const { body } = await call(s, 'GET', '/api/admin/games')
    const games = body.games as Array<{ id: string; visible: boolean; steps: unknown[] }>
    expect(games.map((g) => [g.id, g.visible])).toEqual([
      ['half-baked', true],
      ['judge-rule', false],
      ['think-alike', true],
    ])
    expect(games[1]?.steps.length).toBeGreaterThan(0)
    expect((await call(s, 'POST', '/api/admin/visibility', { body: { game: 'no-such-game', visible: false } })).status).toBe(400)
  })

  it('try a game solo from a step or a seed, hidden or not; the same seed gives the same task; again starts clean', async () => {
    const s = await start()
    await call(s, 'POST', '/api/admin/visibility', { body: { game: 'half-baked', visible: false } })
    const a = await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'half-baked', seed: 4242 } })
    expect(a.status).toBe(200)
    expect(a.body.view).toMatchObject({ seed: 4242, label: 'Seed 4242', finished: false, locked: null, result: null })
    const b = await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'half-baked', seed: '4242' } })
    expect(b.body.view?.task).toEqual(a.body.view?.task)
    expect(b.body.run).not.toBe(a.body.run)
    const done = await call(s, 'POST', `/api/admin/try/solo/${a.body.run}/submit`, { body: { submission: { position: 3 } } })
    expect(done.body.view).toMatchObject({ finished: true, locked: { position: 3 } })
    expect(done.body.view?.result).not.toBeNull()
    // Locked is final; the other run is untouched.
    const again = await call(s, 'POST', `/api/admin/try/solo/${a.body.run}/submit`, { body: { submission: { position: 9 } } })
    expect(again.body.view).toMatchObject({ locked: { position: 3 } })
    const fresh = await call(s, 'POST', `/api/admin/try/solo/${b.body.run}/submit`, { body: { submission: { position: 9 } } })
    expect(fresh.body.view).toMatchObject({ locked: { position: 9 } })
    // A step plays that step's seed.
    const step = await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'half-baked', step: 1 } })
    expect(step.body.view).toMatchObject({ seed: halfBaked.steps?.[1]?.seed, label: halfBaked.steps?.[1]?.label, step: 1 })
    // Room-only games are tried in a room; bad seeds and steps are refused.
    expect((await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'think-alike' } })).status).toBe(400)
    expect((await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'half-baked', seed: -1 } })).status).toBe(400)
    expect((await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'half-baked', step: 99 } })).status).toBe(400)
    // Solo Try runs stay out of the solo store and are logged as Try events only.
    const types = s.memory.events.map((e) => e.type)
    expect(types).toContain('try_started')
    expect(types).toContain('try_finished')
    expect(types).not.toContain('solo_started')
  })

  it('try a game with actions solo through the same actions as real play', async () => {
    const s = await start()
    const a = await call(s, 'POST', '/api/admin/try/solo', { body: { game: 'judge-rule', step: 0 } })
    const run = a.body.run as string
    expect((a.body.view?.mine as { phase?: string } | null)?.phase).toBe('investigate')
    const called = await call(s, 'POST', `/api/admin/try/solo/${run}/act`, { body: { action: { type: 'call' } } })
    expect(called.status).toBe(200)
    expect((called.body.view?.mine as { phase?: string } | null)?.phase).not.toBe('investigate')
    expect((await call(s, 'POST', `/api/admin/try/solo/${run}/act`, { body: { action: { type: 'nonsense' } } })).status).toBe(400)
  })

  it('opens a Try room: a Rehearsal room on the chosen seed with server-run bots, the Points format when allowed', async () => {
    const s = await start()
    await call(s, 'POST', '/api/admin/visibility', { body: { game: 'think-alike', visible: false } })
    const r = await call(s, 'POST', '/api/admin/try/room', { body: { game: 'think-alike', seed: 99 } })
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ preset: 'party', seed: 99, bots: 3 })
    expect(r.body.secret).toMatch(/^[A-Za-z0-9_-]{20,}$/)
    const room = s.registry.get(r.body.room as string)
    expect(room?.mode).toBe('rehearsal')
    expect(room?.trial).toEqual({ seed: 99 })
    expect(room?.stageSnapshot()).toMatchObject({ botsJoined: 3, names: null })
    // Too few bots for the game is refused; the hidden game was allowed.
    expect((await call(s, 'POST', '/api/admin/try/room', { body: { game: 'think-alike', bots: 1 } })).status).toBe(400)
    expect(s.memory.events.some((e) => e.type === 'room_created' && e.try === true && e.mode === 'rehearsal')).toBe(true)
  })

  it('signs in on the Try page and returns to it, never to an address from the request', async () => {
    const s = await start()
    const ok = await s.app.inject({ method: 'POST', url: '/stats/login', payload: { token: ADMIN, next: '/try' } })
    expect(ok.statusCode).toBe(303)
    expect(ok.headers.location).toBe('/try')
    const odd = await s.app.inject({ method: 'POST', url: '/stats/login', payload: { token: ADMIN, next: 'https://example.com/' } })
    expect(odd.headers.location).toBe('/stats')
    const proto = await s.app.inject({ method: 'POST', url: '/stats/login', payload: { token: 'wrong', next: 'toString' } })
    expect(proto.headers.location).toBe('/stats?denied=1')
  })
})

describe('visibility', () => {
  it('hiding stops new starts at once: lists, room creation and new solo steps; a started step can still be finished', async () => {
    const s = await start()
    const { body: made } = await call(s, 'POST', '/api/solo/player', { admin: false })
    const player = made.id as string
    const started = await call(s, 'POST', '/api/solo/half-baked/0', { admin: false, player, body: {} })
    expect(started.status).toBe(200)

    await call(s, 'POST', '/api/admin/visibility', { body: { game: 'half-baked', visible: false } })
    const listed = (await call(s, 'GET', '/api/games', { admin: false })).body.games as Array<{ id: string }>
    expect(listed.map((g) => g.id)).toEqual(['judge-rule', 'think-alike'])
    const solo = (await call(s, 'GET', '/api/solo', { admin: false, player })).body.games as Array<{ id: string }>
    expect(solo.map((g) => g.id)).toEqual(['judge-rule'])
    const room = await s.app.inject({
      method: 'POST',
      url: '/api/rooms',
      payload: { organizerToken: ORGANIZER, mode: 'rehearsal', preset: 'party', playlist: ['half-baked'] },
    })
    expect(room.statusCode).toBe(400)
    // The started step resumes and finishes; a new one does not open.
    expect((await call(s, 'POST', '/api/solo/half-baked/0', { admin: false, player, body: {} })).status).toBe(200)
    const done = await call(s, 'POST', '/api/solo/half-baked/0/submit', { admin: false, player, body: { submission: { position: 4 } } })
    expect(done.body.view).toMatchObject({ finished: true, next: null })
    const other = await call(s, 'POST', '/api/solo/player', { admin: false })
    expect((await call(s, 'POST', '/api/solo/half-baked/0', { admin: false, player: other.body.id as string, body: {} })).status).toBe(404)

    // Shown again: everything is back.
    await call(s, 'POST', '/api/admin/visibility', { body: { game: 'half-baked', visible: true } })
    expect(((await call(s, 'GET', '/api/games', { admin: false })).body.games as unknown[]).length).toBe(3)
  })

  it('is kept next to the log: every game visible at the first start, a game added later starts hidden', () => {
    const dir = tempDir()
    const first = new Visibility(dir, ['a-game', 'b-game'])
    expect(first.list()).toEqual(['a-game', 'b-game'])
    first.set('b-game', false)
    expect(JSON.parse(readFileSync(join(dir, VISIBILITY_FILE_NAME), 'utf8'))).toEqual({ visible: ['a-game'] })
    const later = new Visibility(dir, ['a-game', 'b-game', 'c-game'])
    expect([later.isVisible('a-game'), later.isVisible('b-game'), later.isVisible('c-game')]).toEqual([true, false, false])
    // Without a data folder: in memory, everything visible.
    expect(new Visibility(null, ['x']).isVisible('x')).toBe(true)
  })

  it('hides every game when its file cannot be read, until the setting is saved again', () => {
    const dir = tempDir()
    writeFileSync(join(dir, VISIBILITY_FILE_NAME), '{ not json')
    const warn = console.warn
    console.warn = () => undefined
    try {
      const v = new Visibility(dir, ['a-game', 'b-game'])
      expect(v.list()).toEqual([])
      v.set('a-game', true)
      expect(JSON.parse(readFileSync(join(dir, VISIBILITY_FILE_NAME), 'utf8'))).toEqual({ visible: ['a-game'] })
    } finally {
      console.warn = warn
    }
  })

  it('after a game folder is gone, the rest works and its history stays readable', async () => {
    const dir = tempDir()
    // A server with all three games plays a Try room of Think Like Everyone Else (logged to the folder).
    const before = await start({ logDir: dir })
    const r = await call(before, 'POST', '/api/admin/try/room', { body: { game: 'think-alike', seed: 3 } })
    const room = before.registry.get(r.body.room as string)
    room?.setHostPlays('Me')
    expect(room?.start()).toEqual({ ok: true })
    await before.close()
    servers.splice(servers.indexOf(before), 1)

    // The same data folder, the game's folder removed.
    const after = await start({ logDir: dir, games: registry(['half-baked', 'judge-rule']) })
    expect(((await call(after, 'GET', '/api/games', { admin: false })).body.games as Array<{ id: string }>).map((g) => g.id)).toEqual([
      'half-baked',
      'judge-rule',
    ])
    const stats = await call(after, 'GET', '/api/stats?rehearsal=1')
    expect(stats.status).toBe(200)
    expect((stats.body.games as Array<{ room: string }>).some((g) => g.room === r.body.room)).toBe(true)
    expect((await call(after, 'GET', '/api/admin/games')).body.games as unknown[]).toHaveLength(2)
    expect((await call(after, 'POST', '/api/admin/try/room', { body: { game: 'think-alike' } })).status).toBe(404)
  })
})
