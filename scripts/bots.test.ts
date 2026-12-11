/**
 * The rehearsal bots against a real server: refused by a Measured room, and in both scenarios a
 * whole game and a rematch driven by a scripted Host. The numbers the bots expect must be the ones
 * the statistics compute from the server's log.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { bestCut, generateCake } from '../shared/src/half-baked/cake.ts'
import { summarizeGames } from '../shared/src/stats.ts'
import { createGameServer, type GameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { BotRefused, startBots } from './bots.ts'
import { createRoom, driveHost, openHost } from './lib/clients.ts'

const ORGANIZER = 'organizer-token-for-tests'
let server: GameServer | null = null

afterEach(async () => {
  await server?.close()
  server = null
})

async function setup(mode: 'rehearsal' | 'measured', roundMs = 2500) {
  server = await createGameServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, organizerToken: ORGANIZER, roundMs }, { quiet: true })
  const created = await createRoom(server.url, ORGANIZER, mode)
  const host = await openHost(server.url, created.room, { secret: created.secret }, { transports: ['websocket'] })
  return { url: server.url, room: created.room, host }
}

/** The Host cuts a little off the best cut: sometimes saved, sometimes not. */
const hostCut = (s: { game: { round: { cakeSeed: number } | null } | null }) => {
  const r = s.game?.round
  if (!r) return null
  return bestCut(generateCake(r.cakeSeed)).cut + 3
}

describe('rehearsal bots', () => {
  it('refuse to join a Measured room, and say why', async () => {
    const { url, room } = await setup('measured')
    const lines: string[] = []
    const run = startBots({ url, room, viewers: 4, log: (l) => lines.push(l) })
    await expect(run.done).rejects.toBeInstanceOf(BotRefused)
    await expect(run.done).rejects.toMatchObject({ code: 'measured-room' })
    await expect(run.done).rejects.toThrow(/Measured room/)
    expect(server?.registry.get(room)?.size).toBe(1) // the Host only
  })

  it('mixed: a dropper, a late joiner, a leaver, and half the eliminated cutting again; the expected numbers match the statistics', async () => {
    const { url, room, host } = await setup('rehearsal')
    const lines: string[] = []
    const run = startBots({ url, room, viewers: 8, seed: 3, games: 2, log: (l) => lines.push(l) })
    await host.until((s) => s.viewersJoined === 7, 15_000)
    expect(host.last?.botsJoined).toBe(7)
    await driveHost(host, { games: 2, cut: hostCut })
    const expected = await run.done
    const log = (server as GameServer).memory.events
    const stats = summarizeGames(log)
    expect(stats).toHaveLength(2)
    const [g1, g2] = stats
    // Every viewer is a bot; seven played the first game, eight the rematch (the late one too).
    expect(g1).toMatchObject({ n: 7, bots: 7, mode: 'rehearsal', lateJoiners: 1 })
    expect(g2?.n).toBeGreaterThanOrEqual(6)
    // The bots expected exactly what the page will show.
    const e1 = expected.find((e) => e.game === g1?.game)
    expect(e1?.stillConnectedAtFinal).toEqual(g1?.stillConnectedAtFinal)
    expect(e1?.rematchParticipation).toEqual(g1?.rematchParticipation)
    // The scenario's shape: two eliminated bots were away at the final (the dropper and the leaver),
    // and in the rematch some eliminated bots cut again and some did not.
    const still = g1?.stillConnectedAtFinal
    expect(still && still.of - still.count).toBe(2)
    const rp = g1?.rematchParticipation
    expect(rp && rp.count > 0 && rp.count < rp.of).toBe(true)
    // Bots are marked in the log, and the late one joined late.
    const joined = log.filter((e) => e.type === 'viewer_joined')
    expect(joined.every((e) => e.bot === true)).toBe(true)
    expect(joined.filter((e) => e.late === true)).toHaveLength(1)
    expect(lines.some((l) => l.includes('then disconnected and stays away'))).toBe(true)
    expect(lines.some((l) => l.includes('leaves before the final'))).toBe(true)
    expect(lines.some((l) => l.includes('stayed connected without cutting'))).toBe(true)
    expect(lines.some((l) => l.startsWith('Expected on /stats'))).toBe(true)
  }, 120_000)

  it('clean: everybody stays and cuts every round', async () => {
    const { url, room, host } = await setup('rehearsal')
    const run = startBots({ url, room, viewers: 8, scenario: 'clean', seed: 5, games: 2, log: () => undefined })
    await host.until((s) => s.viewersJoined === 8, 15_000)
    await driveHost(host, { games: 2, cut: hostCut })
    const expected = await run.done
    const [g1] = summarizeGames((server as GameServer).memory.events)
    expect(g1).toMatchObject({ n: 8, bots: 8, absent: 0, lateJoiners: 0 })
    // Nobody left: every eliminated bot was connected at the final and cut again in the rematch.
    expect(g1?.stillConnectedAtFinal).toEqual({ count: 7, of: 7 })
    expect(g1?.rematchParticipation).toEqual({ count: 7, of: 7 })
    expect(expected[0]?.stillConnectedAtFinal).toEqual(g1?.stillConnectedAtFinal)
    expect(expected[0]?.rematchParticipation).toEqual(g1?.rematchParticipation)
    for (const r of g1?.rounds ?? []) expect(r.cuts).toBe(r.viewers)
  }, 120_000)
})
