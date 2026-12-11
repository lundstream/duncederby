/**
 * Hidden information: two otherwise identical rounds that differ only in where the Host cuts. Until
 * the reveal, everything the server sends to the stage and to every viewer must be byte for byte
 * the same in both runs, including after a stage reload and a viewer reconnect during the closed
 * phase. After the reveal the runs must differ (otherwise the comparison would prove nothing).
 *
 * Real sockets and the real server; the room's clock and randomness are injected, so the two runs
 * produce the same room code, ids, seeds and clocks.
 */
import { bestCut, generateCake } from '@duncederby/shared/half-baked/cake.ts'
import { C2S } from '@duncederby/shared/protocol.ts'
import { deviation } from '@duncederby/shared/rules/cut.ts'
import { describe, expect, it } from 'vitest'
import { type Client, createRoom, joinViewer, openHost, openStage, sleep } from '../../scripts/lib/clients.ts'
import { createGameServer } from './app.ts'
import { DEFAULTS } from './config.ts'
import type { RoomDeps } from './room.ts'
import { token } from './test-helpers.ts'

const ORGANIZER = 'organizer-token-for-tests'

function fakeDeps(): { deps: Partial<RoomDeps>; tick(ms: number): void } {
  let now = 1_800_000_000_000
  let seq = 4242
  const timers: Array<{ at: number; fn: () => void; done: boolean }> = []
  return {
    deps: {
      now: () => now,
      random32: () => {
        seq = (Math.imul(seq, 1103515245) + 12345) >>> 0
        return seq
      },
      schedule(fn, ms) {
        const t = { at: now + ms, fn, done: false }
        timers.push(t)
        return () => {
          t.done = true
        }
      },
    },
    tick(ms) {
      now += ms
      for (const t of timers) {
        if (!t.done && t.at <= now) {
          t.done = true
          t.fn()
        }
      }
    },
  }
}

/** Waits until every queued message (the 200 ms progress throttle included) has been delivered. */
const settle = (): Promise<void> => sleep(320)

interface Run {
  /** Everything the stage and the viewers received before the reveal, per client, in order. */
  before: Record<string, string[]>
  /** What they received at the reveal. */
  after: Record<string, string[]>
}

async function playRound(hostPick: 'best' | 'worst'): Promise<Run> {
  const clock = fakeDeps()
  const server = await createGameServer(
    { ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, organizerToken: ORGANIZER, maxRoomPlayers: 20 },
    { quiet: true, deps: clock.deps },
  )
  const clients: Array<{ socket: { disconnect(): unknown } }> = []
  const ws = { transports: ['websocket' as const] }
  try {
    const created = await createRoom(server.url, ORGANIZER, 'measured')
    const room = created.room
    const host = await openHost(server.url, room, { secret: created.secret, token: token(900) }, ws)
    const stage = await openStage(server.url, room, ws)
    const viewers: Array<Client<unknown>> = []
    for (let i = 1; i <= 4; i++) {
      viewers.push(await joinViewer(server.url, room, token(i), ws))
      await settle()
    }
    clients.push(host, stage, ...viewers)
    clock.tick(1000)
    expect(await host.start()).toEqual({ ok: true })
    await settle()
    const round = host.last?.game?.round
    if (!round) throw new Error('no round')
    const cake = generateCake(round.cakeSeed)
    const best = bestCut(cake).cut
    const away = (k: number): number => (best + k <= cake.width ? best + k : best - k)
    // Viewers cut one by one, a second apart: 1, 3, 5 and 7 columns from the best cut.
    for (const [i, v] of viewers.entries()) {
      clock.tick(1000)
      expect(await v.send(C2S.cut, { played: round.played, position: away(1 + 2 * i) })).toMatchObject({ ok: true })
      await settle()
    }
    // The only difference: the Host cuts on the best boundary, or far away from it.
    clock.tick(1000)
    expect(await host.cut(hostPick === 'best' ? best : away(30))).toMatchObject({ ok: true })
    await settle()
    expect(host.last?.phase).toBe('round-closed')
    // During the closed phase: a stage reload and a viewer reconnect.
    clock.tick(2000)
    const stage2 = await openStage(server.url, room, ws)
    clients.push(stage2)
    await settle()
    viewers[0]?.socket.disconnect()
    await settle()
    clock.tick(1000)
    const back = await joinViewer(server.url, room, token(1), ws)
    clients.push(back)
    await settle()
    clock.tick(5000)
    await settle()

    const listeners: Record<string, Client<unknown>> = { stage, stage2, back }
    viewers.forEach((v, i) => {
      listeners[`viewer${i + 1}`] = v
    })
    const before: Record<string, string[]> = {}
    const marks: Record<string, number> = {}
    for (const [name, c] of Object.entries(listeners)) {
      before[name] = c.received.map((m) => JSON.stringify(m))
      marks[name] = c.received.length
    }
    expect(await host.advance()).toEqual({ ok: true })
    await settle()
    const after: Record<string, string[]> = {}
    for (const [name, c] of Object.entries(listeners)) after[name] = c.received.slice(marks[name]).map((m) => JSON.stringify(m))
    return { before, after }
  } finally {
    for (const c of clients) c.socket.disconnect()
    await server.close()
  }
}

describe('hidden information', () => {
  it('sends the stage and every viewer exactly the same before the reveal, whatever the Host cut', async () => {
    const a = await playRound('best')
    const b = await playRound('worst')
    // Something was sent to everyone (the comparison is not of empty lists).
    for (const name of Object.keys(a.before)) expect(a.before[name]?.length ?? 0).toBeGreaterThan(0)
    expect(b.before).toEqual(a.before)
    // The reveal itself differs: the Host's split and the privilege outcome.
    expect(b.after.stage).not.toEqual(a.after.stage)
    const revealOf = (r: Run) => JSON.parse(r.after.stage?.at(-1) ?? 'null')?.data?.game?.reveal
    expect(revealOf(a).hostSaved).toBe(false)
    expect(revealOf(b).hostSaved).toBe(true)
    const host = revealOf(b).host
    expect(deviation(host)).toBeGreaterThan(deviation(revealOf(b).lastAdvancing))
    // And nothing before the reveal named a pixel count, the spread or a save. (Viewers' snapshots do
    // carry positions: each viewer's own confirmed cut.)
    const before = JSON.stringify(a.before)
    for (const word of ['left', 'right', 'spread', 'hostSaved', 'lastAdvancing', 'best']) expect(before).not.toContain(`\\"${word}\\"`)
  }, 60_000)
})
