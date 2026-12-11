/**
 * Server-run test bots, Try rooms and hidden games, through the real Room with a fake clock and the
 * three real games (fixtures may name games).
 */
import { describe, expect, it } from 'vitest'
import halfBaked from '../../games/half-baked/server.ts'
import judge from '../../games/judge-rule/server.ts'
import think from '../../games/think-alike/server.ts'
import type { PointsView } from '@duncederby/shared/protocol.ts'
import { newSecret } from './control-auth.ts'
import { DEFAULT_GAMES_DIR, registryOf } from './games.ts'
import { Room, type RoomOptions } from './room.ts'
import { harness, token } from './test-helpers.ts'

const GAMES = registryOf(
  DEFAULT_GAMES_DIR,
  new Map<string, never>([
    ['half-baked', halfBaked as never],
    ['judge-rule', judge as never],
    ['think-alike', think as never],
  ]),
)

/** Lets the bots' own promises (their game bot's import, their actions) run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20))

function setup(options: Partial<RoomOptions> & { visible?: (id: string) => boolean } = {}) {
  const { visible, ...rest } = options
  const h = harness({ games: GAMES, ...(visible ? { visible } : {}) })
  const room = new Room('BCDF', h.deps, { mode: 'rehearsal', preset: 'party', playlist: ['half-baked'], controlSecret: newSecret(), ...rest })
  room.setConnected(room.host, true)
  const join = (i: number): string => {
    const j = room.join(token(i), 100)
    if (!j.ok) throw new Error(j.error)
    room.setConnected(j.player, true)
    return j.player.id
  }
  /** Moves the clock in steps, letting the bots act between them, until `done` or `ms` have passed. */
  const run = async (ms: number, done: () => boolean = () => false): Promise<void> => {
    for (let t = 0; t < ms && !done(); t += 500) {
      h.tick(500)
      await settle()
    }
  }
  const points = (): PointsView | null | undefined => room.stageSnapshot().game?.points
  return { h, room, join, run, points }
}

describe('server-run test bots', () => {
  it('join Rehearsal rooms only, as "Bot N", counted as test bots', () => {
    const measured = setup({ mode: 'measured' })
    expect(measured.room.addServerBots(3, 100)).toEqual({ ok: false, error: 'measured-room' })
    const t = setup()
    expect(t.room.addServerBots(0, 100)).toEqual({ ok: false, error: 'bad-request' })
    expect(t.room.addServerBots(51, 100)).toEqual({ ok: false, error: 'bad-request' })
    expect(t.room.addServerBots(2.5, 100)).toEqual({ ok: false, error: 'bad-request' })
    expect(t.room.addServerBots(5, 4)).toEqual({ ok: false, error: 'room-full' })
    expect(t.room.addServerBots(3, 100)).toEqual({ ok: true, added: 3 })
    expect(t.room.stageSnapshot()).toMatchObject({ viewersJoined: 3, botsJoined: 3, names: ['Bot 1', 'Bot 2', 'Bot 3'] })
    // Labels and names never reach the log; the bots are marked as bots there.
    const joined = t.h.log.events.filter((e) => e.type === 'viewer_joined')
    expect(joined).toHaveLength(3)
    expect(joined.every((e) => e.bot === true && e.serverRun === true)).toBe(true)
    expect(JSON.stringify(t.h.log.events)).not.toContain('Bot 1')
  })

  for (const game of ['half-baked', 'judge-rule', 'think-alike']) {
    it(`play a counted Party round of ${game} through legal actions`, async () => {
      const t = setup({ playlist: [game] })
      t.room.addServerBots(3, 100)
      expect(t.room.start()).toEqual({ ok: true })
      // Everyone in the round is a bot: the round closes early once all three have locked.
      await t.run(120_000, () => t.room.phase === 'round-closed')
      expect(t.room.phase).toBe('round-closed')
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
      const rv = t.points()?.reveal
      expect(rv?.counted).toBe(true)
      expect(rv?.entries).toBe(3)
      expect(rv?.rows.every((r) => r.place !== null)).toBe(true)
    })
  }

  it('play every round of a Stream game they are in, the final included', async () => {
    const t = setup({ preset: 'stream', playlist: ['half-baked'] })
    t.room.addServerBots(8, 100)
    expect(t.room.start()).toEqual({ ok: true })
    for (let i = 0; i < 20 && t.room.phase !== 'finished'; i++) {
      const r = t.room.stageSnapshot().game?.round
      // The Host cuts at once; the bots play by themselves.
      if (r?.open) t.room.submit(t.room.host.id, r.played, { position: 10 })
      await t.run(20_000, () => t.room.phase === 'round-closed' || t.room.phase === 'final-closed')
      t.h.tick(1000)
      expect(t.room.advance()).toMatchObject({ ok: true })
    }
    expect(t.room.phase).toBe('finished')
    const final = t.room.stageSnapshot().game?.final
    expect(final?.challenger).not.toBeNull()
    const entries = t.h.log.events.filter((e) => e.type === 'entry' && e.role === 'viewer')
    expect(entries.length).toBeGreaterThanOrEqual(9)
  })
})

describe('a Try room', () => {
  it('plays the chosen seed, and "Play this round again" repeats the task and every bot choice with your moves cleared', async () => {
    const t = setup({ trial: { seed: 777 }, playlist: ['half-baked'] })
    const me = t.join(1)
    t.room.addServerBots(3, 100)
    expect(t.room.start()).toEqual({ ok: true })
    const first = t.room.stageSnapshot().game
    expect(first?.round?.seed).toBe(777)
    const cake = (halfBaked.task(777) as { cake: { width: number } }).cake
    expect(t.room.submit(me, 0, { position: 5 })).toMatchObject({ ok: true })
    await t.run(20_000, () => t.room.phase === 'round-closed')
    t.h.tick(1000)
    t.room.advance()
    const before = t.points()?.reveal?.rows ?? []
    expect(before).toHaveLength(4)

    expect(t.room.tryAgain('not-this-game')).toEqual({ ok: true })
    expect(t.room.tryAgain(first?.id as string)).toEqual({ ok: true })
    const again = t.room.stageSnapshot().game
    expect(again?.id).not.toBe(first?.id)
    expect(again?.round?.seed).toBe(777)
    // Your earlier move is gone: the phone may cut again.
    expect(t.room.snapshotFor(me).game?.round?.yours).toBeNull()
    expect(t.room.submit(me, 0, { position: Math.round(cake.width / 2) })).toMatchObject({ ok: true })
    await t.run(20_000, () => t.room.phase === 'round-closed')
    t.h.tick(1000)
    t.room.advance()
    const after = t.points()?.reveal?.rows ?? []
    const bots = (rows: typeof before) => Object.fromEntries(rows.filter((r) => r.label.startsWith('Bot')).map((r) => [r.label, r.entry]))
    expect(bots(after)).toEqual(bots(before))
    const mine = (rows: typeof before) => rows.find((r) => !r.label.startsWith('Bot'))?.entry
    expect(mine(after)).not.toEqual(mine(before))
    expect(t.h.log.events.some((e) => e.type === 'room_created' && e.try === true)).toBe(true)
    expect(t.h.log.events.some((e) => e.type === 'try_again')).toBe(true)
  })

  it('is a Rehearsal room, and only a Try room plays again that way', () => {
    const h = harness({ games: GAMES })
    expect(() => new Room('BCDF', h.deps, { mode: 'measured', game: 'half-baked', controlSecret: newSecret(), trial: { seed: 1 } })).toThrow()
    const t = setup()
    t.room.addServerBots(1, 100)
    t.room.start()
    expect(t.room.tryAgain(t.room.stageSnapshot().game?.id as string)).toEqual({ ok: false, error: 'bad-request' })
  })
})

describe('a hidden game', () => {
  it('stops new sessions at once, lets a running session finish, and stays playable in a Try room', async () => {
    const hidden = new Set<string>()
    const t = setup({ playlist: ['half-baked', 'think-alike'], visible: (id) => !hidden.has(id) })
    t.room.addServerBots(3, 100)
    expect(t.room.start()).toEqual({ ok: true })
    // Hidden while the first game of the playlist runs: the session still plays the second.
    hidden.add('think-alike')
    await t.run(30_000, () => t.room.phase === 'round-closed')
    t.h.tick(1000)
    t.room.advance()
    t.h.tick(1000)
    expect(t.room.advance()).toMatchObject({ ok: true })
    expect(t.room.stageSnapshot().game?.round?.game).toBe('think-alike')
    await t.run(60_000, () => t.room.phase === 'round-closed')
    t.h.tick(1000)
    t.room.advance()
    t.h.tick(1000)
    t.room.advance()
    expect(t.room.phase).toBe('finished')
    // A new session cannot start it.
    expect(t.room.playAgain()).toEqual({ ok: false, error: 'game-hidden' })
    const lobby = setup({ playlist: ['think-alike'], visible: (id) => !hidden.has(id) })
    lobby.room.addServerBots(3, 100)
    expect(lobby.room.start()).toEqual({ ok: false, error: 'game-hidden' })
    // The Try page still opens it.
    const tryRoom = setup({ playlist: ['think-alike'], trial: { seed: 5 }, visible: (id) => !hidden.has(id) })
    tryRoom.room.addServerBots(3, 100)
    expect(tryRoom.room.start()).toEqual({ ok: true })
  })
})
