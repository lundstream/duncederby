/**
 * Hold My Chalk through the server's real Room with a fake clock, and solo through the real routes:
 * the grace window after the clock's zero, whole matches played by the bot in each declared mode
 * (a Party of three rounds with eight server-run bots, one with a playing organizer and seven bots, a
 * Stream game to its end, and the ten solo steps), and the spread a room of bots makes.
 * Fixtures may name games.
 */
import { describe, expect, it } from 'vitest'
import { newSecret } from '../../server/src/control-auth.ts'
import { DEFAULT_GAMES_DIR, registryOf } from '../../server/src/games.ts'
import { createGameServer } from '../../server/src/app.ts'
import { DEFAULTS } from '../../server/src/config.ts'
import { Room, type RoomOptions } from '../../server/src/room.ts'
import { harness, token } from '../../server/src/test-helpers.ts'
import { GRACE_MS, type PointsView } from '@duncederby/shared/protocol.ts'
import bot from './bot.ts'
import { generateDesk, positionAt } from './desk.ts'
import { facts } from './game.ts'
import game from './server.ts'
import type { ChalkShow, StopView } from './view.ts'

const GAMES = registryOf(DEFAULT_GAMES_DIR, new Map([[facts.id, game as never]]))
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20))

function setup(options: Partial<RoomOptions> = {}) {
  const h = harness({ games: GAMES })
  const room = new Room('BCDF', h.deps, {
    mode: 'rehearsal',
    preset: 'party',
    playlist: [facts.id, facts.id, facts.id],
    controlSecret: newSecret(),
    ...options,
  })
  room.setConnected(room.host, true)
  const run = async (ms: number, done: () => boolean): Promise<void> => {
    for (let t = 0; t < ms && !done(); t += 500) {
      h.tick(500)
      await settle()
    }
  }
  const points = (): PointsView | null | undefined => room.stageSnapshot().game?.points
  return { h, room, run, points }
}

describe('the clock of a Hold My Chalk round', () => {
  it('takes a press that arrives in the grace window after the zero, and refuses one after it', () => {
    const t = setup({ playlist: [facts.id], names: true })
    const ids = ['Ada', 'Bea', 'Cy'].map((n, i) => {
      const j = t.room.join(token(i + 1), 100)
      if (!j.ok) throw new Error(j.error)
      t.room.setConnected(j.player, true)
      t.room.setName(j.player, n)
      return j.player.id
    })
    expect(t.room.start()).toEqual({ ok: true })
    const round = t.room.stageSnapshot().game?.round
    if (!round) throw new Error('no round')
    const desk = generateDesk(round.seed)
    t.h.tick(facts.roundMs + GRACE_MS - 1)
    // The press counts by the phone's own time, not by when it arrived.
    const late = t.room.submit(ids[0] as string, round.played, { elapsedMs: 4000 })
    expect(late).toMatchObject({ ok: true })
    t.h.tick(2)
    const after = t.room.submit(ids[1] as string, round.played, { elapsedMs: 4000 })
    expect(after.ok).toBe(false)
    expect(t.room.phase).toBe('round-closed')
    t.h.tick(1000)
    expect(t.room.advance()).toMatchObject({ ok: true })
    const rows = t.points()?.reveal?.rows ?? []
    const ada = rows.find((r) => r.label === 'Ada')?.entry as StopView
    expect(ada.positionMm).toBe(positionAt(desk, 4000))
    expect(
      rows
        .filter((r) => r.entry === null)
        .map((r) => r.label)
        .sort(),
    ).toEqual(['Bea', 'Cy'])
  })
})

describe('the bot plays whole matches', () => {
  it('a Party of three rounds with eight server-run bots: every round counted, places for all, an end', async () => {
    const t = setup()
    expect(t.room.addServerBots(8, 100)).toMatchObject({ ok: true })
    expect(t.room.start()).toEqual({ ok: true })
    const spread: StopView[] = []
    for (let n = 1; n <= 3; n++) {
      await t.run(60_000, () => t.room.phase === 'round-closed')
      expect(t.room.phase).toBe('round-closed')
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
      const rv = t.points()?.reveal
      expect(rv?.number).toBe(n)
      expect(rv?.counted).toBe(true)
      expect(rv?.entries).toBe(8)
      expect(rv?.rows.every((r) => r.place !== null && r.entry !== null)).toBe(true)
      spread.push(...(rv?.rows.map((r) => r.entry as StopView) ?? []))
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
    }
    expect(t.room.phase).toBe('finished')
    expect(t.points()?.standings).toHaveLength(8)
    expect(t.points()?.end).not.toBeNull()
    // A believable spread: some near the edge, some far, and somebody falls in three rounds of eight.
    expect(spread.some((s) => s.fell)).toBe(true)
    expect(spread.some((s) => !s.fell && s.distanceMm < 60)).toBe(true)
    expect(spread.some((s) => !s.fell && s.distanceMm > 100)).toBe(true)
  })

  it('a Party with a playing organizer and seven bots', async () => {
    const t = setup()
    expect(t.room.setHostPlays('Org')).toMatchObject({ ok: true })
    expect(t.room.addServerBots(7, 100)).toMatchObject({ ok: true })
    expect(t.room.start()).toEqual({ ok: true })
    for (let n = 1; n <= 3; n++) {
      const r = t.room.stageSnapshot().game?.round
      if (!r) throw new Error('no round')
      const desk = generateDesk(r.seed)
      expect(t.room.submit(t.room.host.id, r.played, { elapsedMs: desk.edgeMs - 120 })).toMatchObject({ ok: true })
      await t.run(60_000, () => t.room.phase === 'round-closed')
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
      const rv = t.points()?.reveal
      expect(rv?.entries).toBe(8)
      const org = rv?.rows.find((x) => x.label === 'Org')?.entry as StopView
      expect(org).toMatchObject({ elapsedMs: desk.edgeMs - 120, fell: false })
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
    }
    expect(t.room.phase).toBe('finished')
    expect(t.points()?.standings.map((s) => s.label)).toContain('Org')
  })

  it('a Stream game in the Elimination format, to the final and its end', async () => {
    const t = setup({ preset: 'stream', playlist: [facts.id] })
    expect(t.room.addServerBots(8, 100)).toMatchObject({ ok: true })
    expect(t.room.start()).toEqual({ ok: true })
    let rounds = 0
    for (let i = 0; i < 30 && t.room.phase !== 'finished'; i++) {
      const r = t.room.stageSnapshot().game?.round
      if (r?.open) {
        rounds++
        const desk = generateDesk(r.seed)
        t.room.submit(t.room.host.id, r.played, { elapsedMs: desk.edgeMs - 300 })
      }
      await t.run(60_000, () => t.room.phase === 'round-closed' || t.room.phase === 'final-closed')
      t.h.tick(1000)
      t.room.advance()
      t.h.tick(6000)
      if (t.room.phase === 'revealed') t.room.advance()
    }
    expect(t.room.phase).toBe('finished')
    expect(rounds).toBeGreaterThanOrEqual(2)
  })
})

describe('solo', () => {
  it('plays all ten steps through the real routes, with the distance and the best possible stop', async () => {
    const START = Date.parse('2026-12-11T09:00:00Z')
    let now = START
    const s = await createGameServer(
      { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: null, timeZone: 'Europe/Stockholm' },
      { quiet: true, games: GAMES, deps: { now: () => now } },
    )
    const call = async (method: 'GET' | 'POST', url: string, player: string, body?: unknown) => {
      const r = await s.app.inject({
        method,
        url,
        headers: { 'x-solo-player': player },
        ...(body !== undefined ? { payload: body as Record<string, unknown> } : {}),
      })
      return { status: r.statusCode, body: r.json() as Record<string, unknown> }
    }
    try {
      const player = (await s.app.inject({ method: 'POST', url: '/api/solo/player' })).json().id as string
      for (let step = 0; step < 10; step++) {
        const opened = await call('POST', `/api/solo/${facts.id}/${step}`, player, {})
        expect([step, opened.status]).toEqual([step, 200])
        const view = opened.body.view as { task: unknown }
        const input = await bot.play({ task: view.task, seed: 1000 + step, skill: 0.8, view: () => null, act: async () => null })
        const done = await call('POST', `/api/solo/${facts.id}/${step}/submit`, player, { submission: input })
        expect(done.status).toBe(200)
        const result = (done.body.view as { result: { entry: StopView; show: ChalkShow } }).result
        expect(result.entry.elapsedMs).toBe((input as { elapsedMs: number }).elapsedMs)
        expect(result.show.best.fell).toBe(false)
        expect(result.show.best.distanceMm).toBeLessThanOrEqual(result.entry.fell ? Number.POSITIVE_INFINITY : result.entry.distanceMm)
        // The next step opens on the next calendar day.
        now += 24 * 3600 * 1000
      }
    } finally {
      await s.close()
    }
  })
})
