/**
 * The server over real sockets and HTTP: the three client roles, the Host's credential, recovery of
 * a pending reveal, the long-polling transport, bots, room expiry, and every protected endpoint.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bestCut, generateCake } from '../../games/half-baked/cake.ts'
import { C2S, type Reply, S2C, type Snapshot } from '@duncederby/shared/protocol.ts'
import { afterEach, describe, expect, it } from 'vitest'
import { type HostClient, type ViewerClient, createRoom, joinViewer, openClient, openHost, openStage, sendCut, sleep } from '../../scripts/lib/clients.ts'
import { createGameServer, type GameServer } from './app.ts'
import { DEFAULTS, type ServerConfig } from './config.ts'
import { token } from './test-helpers.ts'

const ORGANIZER = 'organizer-token-for-tests'
const ADMIN = 'admin-token-for-the-tests'
const ROUND = 700
let server: GameServer | null = null
const sockets: Array<{ socket: { disconnect(): unknown } }> = []
const tmp: string[] = []

async function start(over: Partial<ServerConfig> = {}): Promise<GameServer> {
  server = await createGameServer(
    {
      ...DEFAULTS,
      appEnv: 'dev',
      port: 0,
      host: '127.0.0.1',
      logDir: null,
      roundMs: ROUND,
      graceMs: 50,
      maxRoomPlayers: 4,
      organizerToken: ORGANIZER,
      adminToken: ADMIN,
      ...over,
    },
    { quiet: true },
  )
  return server
}

afterEach(async () => {
  for (const s of sockets.splice(0)) s.socket.disconnect()
  await server?.close()
  server = null
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true })
})

const track = <T extends { socket: { disconnect(): unknown } }>(c: T): T => {
  sockets.push(c)
  return c
}

async function hostRoom(mode: 'rehearsal' | 'measured' = 'measured'): Promise<{ host: HostClient; room: string; secret: string }> {
  const s = server as GameServer
  const created = await createRoom(s.url, ORGANIZER, mode)
  const host = track(await openHost(s.url, created.room, { secret: created.secret, token: token(1000) }, { transports: ['websocket'] }))
  return { host, room: created.room, secret: created.secret }
}

const viewer = async (room: string, i: number, options: { bot?: boolean; transports?: Array<'polling' | 'websocket'> } = {}): Promise<ViewerClient> => {
  const v = track(await joinViewer((server as GameServer).url, room, token(i), { transports: ['websocket'], ...options }))
  await v.until((s) => s.phase !== undefined, 5000)
  return v
}

describe('server: health and pages', () => {
  it('answers the health check', async () => {
    const s = await start()
    const res = await fetch(`${s.url}/health`)
    const body = (await res.json()) as { status: string; rooms: number; commit: string }
    expect(body).toMatchObject({ status: 'ok', rooms: 0 })
    // The commit the server was built from: a hash from the repository here (or build.json in the image).
    expect(body.commit).toMatch(/^([0-9a-f]{40}|unknown)$/)
    expect(res.status).toBe(200)
  })
})

describe('server: creating a room needs the organizer token', () => {
  it('refuses creation when ORGANIZER_TOKEN is unset', async () => {
    const s = await start({ organizerToken: null })
    const res = await fetch(`${s.url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizerToken: ORGANIZER, mode: 'rehearsal' }),
    })
    expect(res.status).toBe(403)
    expect(s.registry.count).toBe(0)
  })

  it('refuses a wrong token and a missing mode, creates with the right one, and limits wrong guesses', async () => {
    const s = await start({ authFailuresPerMinute: 3 })
    const post = (body: unknown) => fetch(`${s.url}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    expect((await post({ organizerToken: ORGANIZER, mode: 'other' })).status).toBe(400)
    expect((await post({ mode: 'measured' })).status).toBe(401)
    const ok = await post({ organizerToken: ORGANIZER, mode: 'rehearsal' })
    expect(ok.status).toBe(201)
    const data = (await ok.json()) as { room: string; secret: string; mode: string; publicUrl: string | null }
    expect(data).toMatchObject({ mode: 'rehearsal', publicUrl: null })
    expect(data.secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect((await post({ organizerToken: 'wrong-token-wrong-token', mode: 'measured' })).status).toBe(401)
    expect((await post({ organizerToken: 'wrong-token-wrong-token', mode: 'measured' })).status).toBe(401)
    // The bucket is empty now: even the right token waits.
    expect((await post({ organizerToken: ORGANIZER, mode: 'measured' })).status).toBe(429)
    expect(s.registry.count).toBe(1)
  })

  it('sends every shown address from PUBLIC_URL when it is set', async () => {
    const s = await start({ publicUrl: 'https://play.example.com' })
    const created = await createRoom(s.url, ORGANIZER, 'measured')
    expect(created.publicUrl).toBe('https://play.example.com')
    const stage = track(await openStage(s.url, created.room, { transports: ['websocket'] }))
    const reply = (await stage.socket.timeout(2000).emitWithAck(C2S.hello, { role: 'stage', room: created.room })) as Reply<{ publicUrl: string }>
    // A second hello on the same socket is refused; the first one already said where to point people.
    expect(reply).toEqual({ ok: false, error: 'bad-request' })
    const v = track(await openClient<Snapshot>(s.url, token(9), { transports: ['websocket'] }))
    const hello = (await v.send(C2S.hello, { role: 'viewer', token: token(9), room: created.room })) as Reply<{ publicUrl: string }>
    expect(hello).toMatchObject({ ok: true, publicUrl: 'https://play.example.com' })
  })
})

describe('server: the Host credential', () => {
  it('rejects privileged actions from a socket without a controller session', async () => {
    await start()
    const { room } = await hostRoom()
    const v = await viewer(room, 1)
    expect(await v.send(C2S.start)).toEqual({ ok: false, error: 'not-host' })
    expect(await v.send(C2S.revoke)).toEqual({ ok: false, error: 'not-host' })
    expect(await v.send(C2S.reveal, { game: 'g', played: 0 })).toEqual({ ok: false, error: 'not-host' })
    const stage = track(await openStage((server as GameServer).url, room, { transports: ['websocket'] }))
    expect(await stage.send(C2S.start)).toEqual({ ok: false, error: 'not-host' })
    expect(await sendCut(stage, 0, 3)).toEqual({ ok: false, error: 'not-playing' })
    const anonymous = track(await openClient((server as GameServer).url, token(5), { transports: ['websocket'] }))
    expect(await anonymous.send(C2S.start)).toEqual({ ok: false, error: 'not-joined' })
    // A control hello with neither a secret nor a session is refused.
    expect(await anonymous.send(C2S.hello, { role: 'control', room, token: token(5) })).toEqual({ ok: false, error: 'not-host' })
  })

  it('rejects a secret that belongs to another room', async () => {
    const s = await start()
    const a = await createRoom(s.url, ORGANIZER, 'measured')
    const b = await createRoom(s.url, ORGANIZER, 'measured')
    await expect(openHost(s.url, a.room, { secret: b.secret, token: token(7) })).rejects.toMatchObject({ code: 'not-host' })
    // ...and a session from another room too.
    const hostB = track(await openHost(s.url, b.room, { secret: b.secret, token: token(8) }))
    await expect(openHost(s.url, a.room, { session: hostB.session, token: token(7) })).rejects.toMatchObject({ code: 'not-host' })
  })

  it('revokes: the old link and every other session stop working at once, the caller keeps going', async () => {
    const s = await start()
    const { host, room, secret } = await hostRoom()
    const other = track(await openHost(s.url, room, { secret, token: token(2000) }))
    const kicked = new Promise((resolve) => other.socket.on(S2C.kicked, resolve))
    await viewer(room, 1)
    const reply = (await host.send<{ secret: string }>(C2S.revoke)) as Reply<{ secret: string }>
    expect(reply.ok).toBe(true)
    if (!reply.ok) return
    expect(reply.secret).not.toBe(secret)
    expect(await kicked).toEqual({ error: 'revoked' })
    // The old link is rejected; the old session too; the new link works.
    await expect(openHost(s.url, room, { secret, token: token(2001) })).rejects.toMatchObject({ code: 'not-host' })
    await expect(openHost(s.url, room, { session: other.session, token: token(2001) })).rejects.toMatchObject({ code: 'not-host' })
    const fresh = track(await openHost(s.url, room, { secret: reply.secret, token: token(2002) }))
    expect(fresh.session).not.toBe(host.session)
    // The caller's own session still acts.
    expect(await host.start()).toEqual({ ok: true })
  })

  it('a reconnecting controller keeps its session', async () => {
    const s = await start()
    const { host, room } = await hostRoom()
    await viewer(room, 1)
    host.socket.disconnect()
    const again = track(await openHost(s.url, room, { session: host.session, token: token(1000) }))
    expect(again.session).toBe(host.session)
    expect(await again.start()).toEqual({ ok: true })
  })

  it('checks the session on every action, not only at the hello', async () => {
    const s = await start()
    const { host, room } = await hostRoom()
    await viewer(room, 1)
    const live = s.registry.get(room)
    if (!live) throw new Error('no room')
    // The session disappears on the server (as after a revoke from elsewhere) while the socket stays open.
    live.control.revoke('another-session-entirely-another-session-x')
    expect(await host.start()).toEqual({ ok: false, error: 'revoked' })
    expect(live.phase).toBe('lobby')
  })

  it('a device with the controls open cannot also join as a viewer', async () => {
    await start()
    const { room } = await hostRoom()
    await expect(joinViewer((server as GameServer).url, room, token(1000), { transports: ['websocket'] })).rejects.toMatchObject({ code: 'host-device' })
  })
})

describe('server: a round over sockets', () => {
  it('ranks a confirmed cut normally when the viewer is still offline as the round closes', async () => {
    const s = await start()
    const { host, room } = await hostRoom()
    const a = await viewer(room, 1)
    const b = await viewer(room, 2)
    expect(await host.start()).toEqual({ ok: true })
    const open = await a.until((x) => x.phase === 'round-open', 5000)
    const round = open.game?.round
    if (!round) throw new Error('no round')
    const best = bestCut(generateCake(round.seed)).cut
    expect(await sendCut(a, round.played, best)).toEqual({ ok: true, played: round.played, position: best })
    await sendCut(b, round.played, 1)
    a.socket.disconnect()
    await host.until((x) => x.phase === 'round-closed', 5000)
    await host.advance()
    const reveal = (await host.until((x) => x.phase === 'revealed', 5000)).game?.reveal
    expect(reveal).toMatchObject({ entries: 2, missedCount: 0, advancing: 1, eliminated: 1 })
    expect((reveal?.best as { position: number } | null)?.position).toBe(best)
    const back = await viewer(room, 1)
    const snap = await back.until((x) => x.phase === 'revealed', 5000)
    expect(snap.you.status).toBe('challenger')
    expect(snap.game?.reveal?.you).toMatchObject({ advanced: true, rank: 1, entry: { position: best } })
    expect(s.memory.events.filter((e) => e.type === 'connection' && e.connected === false && e.role === 'viewer')).toHaveLength(1)
  })

  it('keeps the place and the confirmed cut through a reload during the round', async () => {
    await start()
    const { host, room } = await hostRoom()
    const a = await viewer(room, 1)
    await viewer(room, 2)
    await host.start()
    const round = (await a.until((x) => x.phase === 'round-open', 5000)).game?.round
    if (!round) throw new Error('no round')
    await sendCut(a, round.played, 12)
    a.socket.disconnect()
    const again = await viewer(room, 1)
    const snap = await again.until((x) => x.phase === 'round-open', 5000)
    expect(snap.game?.round?.yours).toEqual({ position: 12 })
    expect(snap.you.status).toBe('playing')
    expect(await sendCut(again, round.played, 30)).toEqual({ ok: true, played: round.played, position: 12 })
  })

  it('lets the newest tab of a device win and tells the old one', async () => {
    await start()
    const { room } = await hostRoom()
    const first = await viewer(room, 1)
    const kicked = new Promise((resolve) => first.socket.on(S2C.kicked, resolve))
    await viewer(room, 1)
    expect(await kicked).toEqual({ error: 'replaced' })
  })

  it('refuses a full room, malformed messages, and limits the message rate', async () => {
    const s = await start()
    const { room } = await hostRoom()
    await viewer(room, 1)
    await viewer(room, 2)
    await viewer(room, 3)
    await expect(joinViewer(s.url, room, token(4), { transports: ['websocket'] })).rejects.toMatchObject({ code: 'room-full' })
    const a = track(await openClient(s.url, token(1), { transports: ['websocket'] }))
    expect(await a.send(C2S.hello, { token: 'short', role: 'viewer', room })).toEqual({ ok: false, error: 'bad-request' })
    expect(await a.send(C2S.hello, { token: token(1), role: 'viewer', room: 'AEIO' })).toEqual({ ok: false, error: 'no-room' })
    expect(await a.send(C2S.hello, { token: token(1), role: 'host' })).toEqual({ ok: false, error: 'bad-request' })
    await a.send(C2S.hello, { token: token(1), role: 'viewer', room })
    const replies = await Promise.all(
      Array.from({ length: 40 }, () => a.socket.timeout(3000).emitWithAck(C2S.submit, { played: 0, submission: { position: 1 } })),
    )
    expect(replies.filter((r: Reply) => !r.ok && r.error === 'rate-limited').length).toBeGreaterThan(10)
  })

  it('tells the stage and the control how many have cut, and whether the Host has, never where', async () => {
    const s = await start()
    const { host, room } = await hostRoom()
    const stage = track(await openStage(s.url, room, { transports: ['websocket'] }))
    const a = await viewer(room, 1)
    await viewer(room, 2)
    await host.start()
    const round = (await a.until((x) => x.phase === 'round-open', 5000)).game?.round
    const progress = new Promise((resolve) => stage.socket.once(S2C.progress, resolve))
    await sendCut(a, round?.played ?? -1, 3)
    expect(await progress).toMatchObject({ lockedCount: 1, playerCount: 3, hostLocked: false })
    await host.until((x) => x.phase === 'round-open', 5000)
    await host.cut(9)
    const after = await stage.until((x) => x.game?.round?.hostLocked === true, 5000)
    expect(JSON.stringify(after)).not.toContain('"position":9')
    expect(host.last?.yours).toMatchObject({ locked: { position: 9 } })
  })

  it('completes a confirmed cut over long polling only', async () => {
    await start()
    const { host, room } = await hostRoom()
    const polling = await viewer(room, 1, { transports: ['polling'] })
    expect(polling.socket.io.engine.transport.name).toBe('polling')
    await viewer(room, 2)
    await host.start()
    const round = (await polling.until((x) => x.phase === 'round-open', 5000)).game?.round
    if (!round) throw new Error('no round')
    expect(await sendCut(polling, round.played, 5)).toEqual({ ok: true, played: round.played, position: 5 })
    const locked = await polling.until((x) => (x.game?.round?.yours as { position: number } | null)?.position === 5, 5000)
    expect(locked.game?.round?.yours).toEqual({ position: 5 })
    expect(polling.socket.io.engine.transport.name).toBe('polling')
  })
})

describe('server: a pending reveal survives the controls going away', () => {
  async function closedRound(): Promise<{ s: GameServer; host: HostClient; room: string; a: ViewerClient; stage: Awaited<ReturnType<typeof openStage>> }> {
    const s = await start()
    const { host, room } = await hostRoom()
    const stage = track(await openStage(s.url, room, { transports: ['websocket'] }))
    const a = await viewer(room, 1)
    const b = await viewer(room, 2)
    await host.start()
    const round = (await a.until((x) => x.phase === 'round-open', 5000)).game?.round
    if (!round) throw new Error('no round')
    await sendCut(a, round.played, 4)
    await sendCut(b, round.played, 40)
    await host.until((x) => x.phase === 'round-open', 5000)
    await host.cut(20)
    await host.until((x) => x.phase === 'round-closed', 5000)
    return { s, host, room, a, stage }
  }

  it('restores the pending reveal on reconnect without exposing the result to anyone', async () => {
    const { s, host, room, a, stage } = await closedRound()
    host.socket.disconnect()
    await sleep(100)
    const again = track(await openHost(s.url, room, { session: host.session, token: token(1000) }))
    const snap = await again.until((x) => x.phase === 'round-closed', 5000)
    for (const view of [snap, stage.last, a.last]) {
      expect(view?.phase).toBe('round-closed')
      expect(view?.game?.reveal).toBeNull()
      expect(view?.game?.final).toBeNull()
      expect(view?.game?.hostSaves).toBe(0)
      expect(view?.game?.remaining).toBe(2)
    }
    expect(a.last?.you.lastResult).toBeNull()
    expect(a.last?.you.status).toBe('playing')
    expect(snap.game?.revealAgeMs).toBeNull()
    expect(s.memory.events.some((e) => e.type === 'revealed')).toBe(false)
  })

  it('never plays the reveal twice: a reveal repeated after a reconnect does nothing', async () => {
    const { s, host, room } = await closedRound()
    const g = host.last?.game
    if (!g?.round) throw new Error('no game')
    const ref = { game: g.id, played: g.round.played }
    await sleep(900)
    expect(await host.send(C2S.reveal, ref)).toEqual({ ok: true })
    // The ack was lost, the phone slept: the controls come back and press again.
    host.socket.disconnect()
    const again = track(await openHost(s.url, room, { session: host.session, token: token(1000) }))
    await again.until((x) => x.phase === 'revealed', 5000)
    await sleep(900)
    expect(await again.send(C2S.reveal, ref)).toEqual({ ok: true, already: true })
    expect(again.last?.phase).toBe('revealed')
    expect(s.memory.events.filter((e) => e.type === 'revealed')).toHaveLength(1)
    // A repeated "next" opens the next round once.
    expect(await again.send(C2S.next, ref)).toEqual({ ok: true })
    expect(await again.send(C2S.next, ref)).toEqual({ ok: true, already: true })
    expect(s.memory.events.filter((e) => e.type === 'round_opened')).toHaveLength(2)
  })

  it('does not leave the room stuck: the reconnected controls reveal and go on', async () => {
    const { s, host, room, a } = await closedRound()
    host.socket.disconnect()
    const again = track(await openHost(s.url, room, { session: host.session, token: token(1000) }))
    await again.until((x) => x.phase === 'round-closed', 5000)
    expect(await again.advance()).toEqual({ ok: true })
    await again.until((x) => x.phase === 'revealed', 5000)
    expect(await again.advance()).toEqual({ ok: true })
    const next = await again.until((x) => x.phase === 'final-open', 5000)
    expect(next.game?.round?.kind).toBe('final')
    await a.until((x) => x.phase === 'final-open', 5000)
  })
})

describe('server: test bots', () => {
  it('rejects a bot from a Measured room and admits it to a Rehearsal room, counted as a bot', async () => {
    const s = await start()
    const measured = await hostRoom('measured')
    await expect(joinViewer(s.url, measured.room, token(1), { bot: true, transports: ['websocket'] })).rejects.toMatchObject({ code: 'measured-room' })
    const rehearsal = await hostRoom('rehearsal')
    await viewer(rehearsal.room, 2, { bot: true })
    await viewer(rehearsal.room, 3)
    const snap = await rehearsal.host.until((x) => x.viewersJoined === 2, 5000)
    expect(snap.botsJoined).toBe(1)
    expect(s.memory.events.find((e) => e.type === 'viewer_joined' && e.bot === true)).toBeTruthy()
  })
})

describe('server: rooms expire', () => {
  it('removes a room without activity and tells its clients', async () => {
    const s = await start({ idleRoomMs: 0 })
    const { room } = await hostRoom()
    const v = await viewer(room, 1)
    const kicked = new Promise((resolve) => v.socket.on(S2C.kicked, resolve))
    expect(s.registry.sweep(0)).toEqual([room])
    expect(await kicked).toEqual({ error: 'no-room' })
    expect(s.registry.get(room)).toBeUndefined()
  })
})

describe('server: the statistics need the admin token', () => {
  /** A stand-in for the built client: the pages the server sends. */
  function fakeClient(): string {
    const dir = mkdtempSync(join(tmpdir(), 'dd-client-'))
    tmp.push(dir)
    mkdirSync(join(dir, 'assets'))
    for (const page of ['index', 'host', 'play', 'stage', 'control', 'specimen']) writeFileSync(join(dir, `${page}.html`), `<html><p>${page}</p></html>`)
    writeFileSync(join(dir, 'stats.html'), '<html><p>stats app</p></html>')
    writeFileSync(join(dir, 'admin.html'), '<html><p>sign in</p></html>')
    return dir
  }
  const endpoints = ['/api/stats', '/api/stats?rehearsal=1', '/api/log']

  it('denies every endpoint without the token, with a wrong one, and always when ADMIN_TOKEN is unset', async () => {
    const s = await start({ clientDir: fakeClient() })
    for (const path of endpoints) {
      expect((await fetch(`${s.url}${path}`)).status).toBe(401)
      expect((await fetch(`${s.url}${path}`, { headers: { Authorization: 'Bearer not-the-admin-token' } })).status).toBe(401)
      expect((await fetch(`${s.url}${path}`, { headers: { Authorization: `Bearer ${ADMIN}` } })).status).toBe(200)
    }
    const page = await fetch(`${s.url}/stats`)
    expect(page.status).toBe(401)
    expect(await page.text()).toContain('sign in')
    // The page files are never served by name.
    expect((await fetch(`${s.url}/stats.html`)).status).toBe(404)
    expect((await fetch(`${s.url}/admin.html`)).status).toBe(404)
    await s.close()
    server = null
    const locked = await start({ clientDir: fakeClient(), adminToken: null })
    for (const path of endpoints) {
      expect((await fetch(`${locked.url}${path}`, { headers: { Authorization: `Bearer ${ADMIN}` } })).status).toBe(401)
    }
    const login = await fetch(`${locked.url}/stats/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: ADMIN }).toString(),
      redirect: 'manual',
    })
    expect(login.headers.get('set-cookie')).toBeNull()
  })

  it('signs in with the form (never a URL), then serves the page, the data and the log with the session cookie', async () => {
    const s = await start({ clientDir: fakeClient() })
    const form = (t: string) =>
      fetch(`${s.url}/stats/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: t }).toString(),
        redirect: 'manual',
      })
    const wrong = await form('not-the-admin-token')
    expect(wrong.status).toBe(303)
    expect(wrong.headers.get('set-cookie')).toBeNull()
    const right = await form(ADMIN)
    expect(right.status).toBe(303)
    expect(right.headers.get('location')).toBe('/stats')
    const cookie = (right.headers.get('set-cookie') ?? '').split(';')[0] as string
    expect(right.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/)
    const page = await fetch(`${s.url}/stats`, { headers: { Cookie: cookie } })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('stats app')
    const data = await fetch(`${s.url}/api/stats`, { headers: { Cookie: cookie } })
    expect(data.status).toBe(200)
    expect(await data.json()).toMatchObject({ games: [], includeRehearsal: false })
    const log = await fetch(`${s.url}/api/log`, { headers: { Cookie: cookie } })
    expect(log.status).toBe(200)
    expect(log.headers.get('content-disposition')).toContain('events.jsonl')
    // Signing out ends the session.
    await fetch(`${s.url}/stats/logout`, { method: 'POST', headers: { Cookie: cookie }, redirect: 'manual' })
    expect((await fetch(`${s.url}/api/stats`, { headers: { Cookie: cookie } })).status).toBe(401)
  })

  it('leaves rehearsal games out of the statistics unless asked', async () => {
    const s = await start()
    const r = await hostRoom('rehearsal')
    await viewer(r.room, 1)
    await r.host.start()
    const m = await hostRoom('measured')
    await viewer(m.room, 2)
    await m.host.start()
    const auth = { headers: { Authorization: `Bearer ${ADMIN}` } }
    const plain = (await (await fetch(`${s.url}/api/stats`, auth)).json()) as { games: Array<{ mode: string }>; rehearsalGames: number }
    expect(plain.games.map((g) => g.mode)).toEqual(['measured'])
    expect(plain.rehearsalGames).toBe(1)
    const all = (await (await fetch(`${s.url}/api/stats?rehearsal=1`, auth)).json()) as { games: Array<{ mode: string }> }
    expect(all.games.map((g) => g.mode).sort()).toEqual(['measured', 'rehearsal'])
  })
})
