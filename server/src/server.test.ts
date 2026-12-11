import { generateCake, bestCut } from '@duncederby/shared/half-baked/cake.ts'
import { C2S, type Reply, S2C, type Snapshot } from '@duncederby/shared/protocol.ts'
import { io as connect, type Socket } from 'socket.io-client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createGameServer, type GameServer } from './app.ts'
import { DEFAULTS } from './config.ts'
import { token } from './test-helpers.ts'

const ROUND = 700
let server: GameServer
const sockets: Socket[] = []

beforeEach(async () => {
  server = await createGameServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, roundMs: ROUND, graceMs: 50, maxRoomPlayers: 4 }, { quiet: true })
})

afterEach(async () => {
  for (const s of sockets.splice(0)) s.disconnect()
  await server.close()
})

interface Client {
  socket: Socket
  last: Snapshot | null
  states: Snapshot[]
  send<T = unknown>(event: string, payload?: unknown): Promise<Reply<T>>
  until(pred: (s: Snapshot) => boolean, ms?: number): Promise<Snapshot>
}

async function client(): Promise<Client> {
  const socket = connect(server.url, { transports: ['websocket'], forceNew: true, reconnection: false })
  sockets.push(socket)
  const c: Client = {
    socket,
    last: null,
    states: [],
    send: (event, payload) => socket.timeout(3000).emitWithAck(event, payload),
    until(pred, ms = 5000) {
      if (c.last && pred(c.last)) return Promise.resolve(c.last)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out; last phase ${c.last?.phase}`)), ms)
        const on = (s: Snapshot): void => {
          if (!pred(s)) return
          clearTimeout(timer)
          socket.off(S2C.state, on)
          resolve(s)
        }
        socket.on(S2C.state, on)
      })
    },
  }
  socket.on(S2C.state, (s: Snapshot) => {
    c.last = s
    c.states.push(s)
  })
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('connect_error', reject)
  })
  return c
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Presses the space bar until the server accepts it (it ignores presses during the cooldown). */
async function space(host: Client): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const r = await host.send(C2S.advance)
    if (r.ok) return
    if (r.error !== 'too-soon') throw new Error(r.error)
    await sleep(100)
  }
  throw new Error('advance never accepted')
}

async function hostRoom(): Promise<{ host: Client; room: string }> {
  const host = await client()
  const r = await host.send<{ room: string }>(C2S.hello, { token: token(1000), role: 'host' })
  if (!r.ok) throw new Error(r.error)
  return { host, room: r.room }
}

async function viewer(room: string, i: number): Promise<Client> {
  const v = await client()
  const r = await v.send(C2S.hello, { token: token(i), role: 'viewer', room })
  if (!r.ok) throw new Error(r.error)
  await v.until((s) => s.phase !== undefined)
  return v
}

describe('server', () => {
  it('answers the health check', async () => {
    const res = await fetch(`${server.url}/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'ok', rooms: 0 })
  })

  it('serves the statistics from the log', async () => {
    const empty = (await (await fetch(`${server.url}/api/stats`)).json()) as { games: unknown[] }
    expect(empty.games).toEqual([])
    const { host, room } = await hostRoom()
    await viewer(room, 1)
    await host.send(C2S.start)
    const res = (await (await fetch(`${server.url}/api/stats`)).json()) as { games: Array<{ n: number; game: string }> }
    expect(res.games).toHaveLength(1)
    expect(res.games[0]?.n).toBe(1)
  })

  it('ranks a confirmed cut normally when the viewer is still offline as the round closes', async () => {
    const { host, room } = await hostRoom()
    const a = await viewer(room, 1)
    const b = await viewer(room, 2)
    expect((await host.send(C2S.start)).ok).toBe(true)
    const open = await a.until((s) => s.phase === 'round-open')
    const round = open.game?.round
    if (!round) throw new Error('no round')
    const best = bestCut(generateCake(round.cakeSeed)).cut
    const ack = await a.send<{ position: number }>(C2S.cut, { played: round.played, position: best })
    expect(ack).toEqual({ ok: true, played: round.played, position: best })
    // B cuts badly; A disconnects and stays away until after the round has closed.
    await b.send(C2S.cut, { played: round.played, position: 1 })
    a.socket.disconnect()
    await host.until((s) => s.phase === 'round-closed', 5000)
    await space(host)
    const reveal = (await host.until((s) => s.phase === 'revealed')).game?.reveal
    expect(reveal).toMatchObject({ cutCount: 2, missedCount: 0, advancing: 1, eliminated: 1 })
    expect(reveal?.best?.position).toBe(best)
    // A comes back with the same device token: still in the game, and told it advanced.
    const back = await client()
    expect((await back.send(C2S.hello, { token: token(1), role: 'viewer', room })).ok).toBe(true)
    const snap = await back.until((s) => s.phase === 'revealed')
    expect(snap.you.status).toBe('challenger')
    expect(snap.game?.reveal?.you).toMatchObject({ advanced: true, rank: 1, cut: { position: best } })
    const disconnected = server.memory.events.filter((e) => e.type === 'connection' && e.connected === false)
    expect(disconnected).toHaveLength(1)
  })

  it('keeps the place and the confirmed cut through a reload during the round', async () => {
    const { host, room } = await hostRoom()
    const a = await viewer(room, 1)
    await viewer(room, 2)
    await host.send(C2S.start)
    const round = (await a.until((s) => s.phase === 'round-open')).game?.round
    if (!round) throw new Error('no round')
    await a.send(C2S.cut, { played: round.played, position: 12 })
    a.socket.disconnect()
    const again = await client()
    await again.send(C2S.hello, { token: token(1), role: 'viewer', room })
    const snap = await again.until((s) => s.phase === 'round-open')
    expect(snap.game?.round?.yourCut).toEqual({ position: 12 })
    expect(snap.you.status).toBe('playing')
    // A resend after a reconnect (the phone retries) returns the cut the server already has.
    expect(await again.send(C2S.cut, { played: round.played, position: 30 })).toEqual({ ok: true, played: round.played, position: 12 })
  })

  it('lets the newest tab of a device win and tells the old one', async () => {
    const { room } = await hostRoom()
    const first = await viewer(room, 1)
    const kicked = new Promise((resolve) => first.socket.on(S2C.kicked, resolve))
    await viewer(room, 1)
    expect(await kicked).toEqual({ error: 'replaced' })
  })

  it('only lets the Host start, and refuses a full room', async () => {
    const { room } = await hostRoom()
    const a = await viewer(room, 1)
    expect(await a.send(C2S.start)).toEqual({ ok: false, error: 'not-host' })
    await viewer(room, 2)
    await viewer(room, 3)
    const extra = await client()
    expect(await extra.send(C2S.hello, { token: token(4), role: 'viewer', room })).toEqual({ ok: false, error: 'room-full' })
    const intruder = await client()
    expect(await intruder.send(C2S.hello, { token: token(5), role: 'host', room })).toEqual({ ok: false, error: 'not-host' })
  })

  it('rejects malformed messages and limits the message rate', async () => {
    const { room } = await hostRoom()
    const a = await client()
    expect(await a.send(C2S.hello, { token: 'short', role: 'viewer', room })).toEqual({ ok: false, error: 'bad-request' })
    expect(await a.send(C2S.hello, { token: token(1), role: 'viewer', room: 'AEIO' })).toEqual({ ok: false, error: 'no-room' })
    await a.send(C2S.hello, { token: token(1), role: 'viewer', room })
    const replies = await Promise.all(Array.from({ length: 40 }, () => a.send(C2S.cut, { played: 0, position: 1 })))
    const limited = replies.filter((r) => !r.ok && r.error === 'rate-limited').length
    expect(limited).toBeGreaterThan(10)
  })

  it('tells the Host how many have cut while the round is open', async () => {
    const { host, room } = await hostRoom()
    const a = await viewer(room, 1)
    await viewer(room, 2)
    await host.send(C2S.start)
    const round = (await a.until((s) => s.phase === 'round-open')).game?.round
    const progress = new Promise((resolve) => host.socket.once(S2C.progress, resolve))
    await a.send(C2S.cut, { played: round?.played, position: 3 })
    expect(await progress).toMatchObject({ cutCount: 1, playerCount: 3 })
  })
})
