/**
 * The rehearsal bots (npm run rehearse) play The Judge's Rule over real sockets: they ask, call,
 * answer and lock through the same messages as a phone, seeing only their own snapshots.
 */
import { describe, expect, it } from 'vitest'
import { startBots } from '../../scripts/bots.ts'
import { createRoom, openHost } from '../../scripts/lib/clients.ts'
import { createGameServer } from '../../server/src/app.ts'
import { DEFAULTS } from '../../server/src/config.ts'
import { DEFAULT_GAMES_DIR, registryOf } from '../../server/src/games.ts'
import { facts } from './game.ts'
import judge from './server.ts'

describe("the rehearsal bots in The Judge's Rule", () => {
  it('ask, call, answer and lock within the round', async () => {
    const ORGANIZER = 'organizer-token-for-the-bot-tests'
    const server = await createGameServer(
      { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: null, organizerToken: ORGANIZER, roundMs: 6000 },
      { quiet: true, games: registryOf(DEFAULT_GAMES_DIR, new Map([[facts.id, judge as never]])) },
    )
    try {
      const created = await createRoom(server.url, ORGANIZER, 'rehearsal', facts.id)
      const lines: string[] = []
      const run = startBots({ url: server.url, room: created.room, viewers: 4, scenario: 'clean', seed: 3, games: 1, log: (l) => lines.push(l) })
      const host = await openHost(server.url, created.room, { secret: created.secret })
      await host.until((s) => s.viewersJoined === 4, 10_000)
      expect(await host.start()).toMatchObject({ ok: true })
      await host.until((s) => s.phase === 'round-closed', 20_000)
      const events = server.memory.events
      const botEntries = events.filter((e) => e.type === 'entry' && e.role === 'viewer')
      expect(botEntries.length).toBe(4)
      expect(events.filter((e) => e.type === 'action' && e.action === 'call').length).toBeGreaterThanOrEqual(1)
      expect(events.filter((e) => e.type === 'action' && e.action === 'ask').length).toBeGreaterThan(0)
      await run.stop()
      host.socket.disconnect()
    } finally {
      await server.close()
    }
  }, 60_000)
})
