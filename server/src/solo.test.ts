/**
 * Solo play through the real HTTP routes, with Half Baked as the fixture game: the step list, the
 * next-day rule in TIME_ZONE, resuming, final submissions, the result with the best possible cut,
 * and a log that never holds the raw player id.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { bestCut, generateCake } from '../../games/half-baked/cake.ts'
import { type GameServer, createGameServer } from './app.ts'
import { DEFAULTS } from './config.ts'
import { playerKey } from './solo-store.ts'
import { HALF_BAKED, fixtureGames } from './test-helpers.ts'

const ADMIN = 'admin-token-for-the-solo-tests'
let server: GameServer | null = null

afterEach(async () => {
  await server?.close()
  server = null
})

// 2026-12-11 10:00 in Stockholm.
const START = Date.parse('2026-12-11T09:00:00Z')

async function start(allowTestClock = true): Promise<GameServer> {
  server = await createGameServer(
    { ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, adminToken: ADMIN, allowTestClock, timeZone: 'Europe/Stockholm' },
    { quiet: true, games: fixtureGames(), deps: { now: () => START } },
  )
  return server
}

async function json(s: GameServer, method: 'GET' | 'POST', url: string, o: { player?: string; body?: unknown; admin?: boolean } = {}) {
  const r = await s.app.inject({
    method,
    url,
    headers: { ...(o.player ? { 'x-solo-player': o.player } : {}), ...(o.admin ? { authorization: `Bearer ${ADMIN}` } : {}) },
    ...(o.body !== undefined ? { payload: o.body as Record<string, unknown> } : {}),
  })
  return { status: r.statusCode, body: r.json() as Record<string, unknown> & { view?: Record<string, unknown> } }
}

describe('solo play', () => {
  it('opens the first step, keeps the next for the next date, and shows the best possible cut', async () => {
    const s = await start()
    const { body: made } = await json(s, 'POST', '/api/solo/player')
    const player = made.id as string
    expect(player).toMatch(/^[0-9a-f]{32}$/)

    const list = await json(s, 'GET', '/api/solo', { player })
    const hb = (list.body.games as Array<{ id: string; steps: Array<{ status: string }> }>).find((g) => g.id === HALF_BAKED)
    expect(hb?.steps.slice(0, 3).map((x) => x.status)).toEqual(['open', 'locked', 'locked'])

    const opened = await json(s, 'POST', `/api/solo/${HALF_BAKED}/0`, { player, body: {} })
    expect(opened.status).toBe(200)
    const view = opened.body.view as { task: { cakeSeed: number }; result: unknown; locked: unknown }
    expect(view.result).toBeNull()
    expect(view.locked).toBeNull()
    const cake = generateCake(view.task.cakeSeed)
    const best = bestCut(cake).cut

    // A bad cut is refused and changes nothing; a good one is final.
    expect((await json(s, 'POST', `/api/solo/${HALF_BAKED}/0/submit`, { player, body: { submission: { position: -3 } } })).status).toBe(400)
    const done = await json(s, 'POST', `/api/solo/${HALF_BAKED}/0/submit`, { player, body: { submission: { position: best + 2 } } })
    const result = (
      done.body.view as { result: { entry: { position: number }; show: { optimum: { position: number } } }; next: { status: string; opensOn: string } }
    ).result
    expect(result.entry.position).toBe(best + 2)
    expect(result.show.optimum.position).toBe(best)
    expect((done.body.view as { next: unknown }).next).toMatchObject({ status: 'locked', opensOn: '2026-12-12' })
    const again = await json(s, 'POST', `/api/solo/${HALF_BAKED}/0/submit`, { player, body: { submission: { position: best } } })
    expect((again.body.view as { result: { entry: { position: number } } }).result.entry.position).toBe(best + 2)

    // The next step is refused today and opens tomorrow (the test clock, with the admin token).
    expect((await json(s, 'POST', `/api/solo/${HALF_BAKED}/1`, { player, body: {} })).status).toBe(409)
    expect((await json(s, 'POST', '/api/admin/clock', { body: { days: 1 } })).status).toBe(401)
    expect((await json(s, 'POST', '/api/admin/clock', { body: { days: 1 }, admin: true })).status).toBe(200)
    const next = await json(s, 'POST', `/api/solo/${HALF_BAKED}/1`, { player, body: {} })
    expect(next.status).toBe(200)
    const seed1 = (next.body.view as { task: { cakeSeed: number } }).task.cakeSeed
    expect(seed1).not.toBe(view.task.cakeSeed)
    // An unfinished step is resumed as it was.
    const resumed = await json(s, 'POST', `/api/solo/${HALF_BAKED}/1`, { player, body: {} })
    expect((resumed.body.view as { task: { cakeSeed: number }; result: unknown }).task.cakeSeed).toBe(seed1)
    const steps = ((await json(s, 'GET', '/api/solo', { player })).body.games as Array<{ id: string; steps: Array<{ status: string }> }>).find(
      (g) => g.id === HALF_BAKED,
    )?.steps
    expect(steps?.slice(0, 3).map((x) => x.status)).toEqual(['finished', 'started', 'locked'])

    // The log has the solo events with a digest of the player id, never the id itself.
    const events = s.memory.events
    expect(events.filter((e) => e.type === 'solo_started').map((e) => e.step)).toEqual([0, 1])
    expect(events.find((e) => e.type === 'solo_finished')).toMatchObject({ player: playerKey(player), minigame: HALF_BAKED, step: 0, date: '2026-12-11' })
    expect(events.filter((e) => e.type === 'solo_visit').map((e) => e.date)).toEqual(['2026-12-11', '2026-12-12'])
    expect(JSON.stringify(events)).not.toContain(player)
  })

  it('needs a player id, and has no test clock unless it is allowed', async () => {
    const s = await start(false)
    expect((await json(s, 'GET', '/api/solo')).status).toBe(400)
    expect((await json(s, 'GET', '/api/solo', { player: 'not-an-id' })).status).toBe(400)
    expect((await json(s, 'POST', '/api/admin/clock', { body: { days: 1 }, admin: true })).status).toBe(404)
    expect((await json(s, 'POST', '/api/solo/no-such-game/0', { player: '0'.repeat(32), body: {} })).status).toBe(404)
  })
})
