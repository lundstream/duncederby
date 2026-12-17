/**
 * Socket clients for the simulation, the rehearsal bots and the tests: a viewer, the stage and
 * the Host's control, over real socket.io connections, plus room creation over HTTP.
 *
 * A client only ever sees what its role receives from the server. The control client's helpers
 * (`reveal`, `next`, `advance`) name the round they mean, as the control page does.
 */
import { createRng, type Rng } from '../../shared/src/profile/rng.ts'
import {
  C2S,
  type ControlSnapshot,
  type DisplayState,
  type DisplayWelcome,
  type HelloReply,
  type Progress,
  type Reply,
  type RoomMode,
  S2C,
  SOCKET_PATH,
  type Snapshot,
  type StageSnapshot,
} from '../../shared/src/protocol.ts'
import { io as connect, type Socket } from 'socket.io-client'

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface Client<S> {
  socket: Socket
  token: string
  last: S | null
  /** Every snapshot and progress message received, in order (tests compare them). */
  received: Array<{ event: string; data: unknown }>
  until(pred: (s: S) => boolean, ms: number): Promise<S>
  send<T = unknown>(event: string, payload?: unknown): Promise<Reply<T> | null>
}

export interface ClientOptions {
  /** Socket.io transports; the default is long polling, then an upgrade to WebSocket. */
  transports?: Array<'polling' | 'websocket'>
  /** Headers of every request, as a browser would send them (Origin, Cookie). */
  headers?: Record<string, string>
}

/** A random device token from a seeded generator (32 hex characters). */
export function tokenFrom(rng: Rng): string {
  let t = ''
  for (let i = 0; i < 4; i++) t += rng.uint32().toString(16).padStart(8, '0')
  return t
}

/** A normally distributed number (Box-Muller) from the seeded generator. */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-9, rng.next())
  const v = rng.next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export async function openClient<S>(url: string, token: string, options: ClientOptions = {}): Promise<Client<S>> {
  const socket = connect(url, {
    path: SOCKET_PATH,
    transports: options.transports ?? ['polling', 'websocket'],
    ...(options.headers ? { extraHeaders: options.headers } : {}),
    forceNew: true,
    reconnection: false,
  })
  const waiters = new Set<{ pred: (s: S) => boolean; resolve: (s: S) => void }>()
  const c: Client<S> = {
    socket,
    token,
    last: null,
    received: [],
    until(pred, ms) {
      if (c.last && pred(c.last)) return Promise.resolve(c.last)
      return new Promise((resolve, reject) => {
        const w = {
          pred,
          resolve: (s: S) => {
            clearTimeout(timer)
            waiters.delete(w)
            resolve(s)
          },
        }
        const timer = setTimeout(() => {
          waiters.delete(w)
          reject(new Error(`timed out after ${ms} ms (phase ${(c.last as { phase?: string } | null)?.phase})`))
        }, ms)
        waiters.add(w)
      })
    },
    async send(event, payload) {
      if (!socket.connected) return null
      return (await socket
        .timeout(5000)
        .emitWithAck(event, payload)
        .catch(() => null)) as Reply | null
    },
  }
  socket.on(S2C.state, (s: S) => {
    c.last = s
    c.received.push({ event: S2C.state, data: s })
    for (const w of [...waiters]) if (w.pred(s)) w.resolve(s)
  })
  socket.on(S2C.progress, (p: Progress) => c.received.push({ event: S2C.progress, data: p }))
  socket.on(S2C.kicked, (k: unknown) => c.received.push({ event: S2C.kicked, data: k }))
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('connect_error', reject)
  })
  return c
}

/* ---------- "Start a party": a waiting TV, a trusted phone, the host's phone ---------- */

export interface DisplayClient extends Client<StageSnapshot> {
  welcome: DisplayWelcome
  /** What the TV was told since its hello, in order. */
  states: DisplayState[]
}

/** A TV that waits to be set up (the role of /tv), or the same TV back with its credential. */
export async function openDisplay(url: string, options: ClientOptions & { display?: string } = {}): Promise<DisplayClient> {
  const c = (await openClient<StageSnapshot>(url, '', options)) as DisplayClient
  c.states = []
  c.socket.on(S2C.display, (s: DisplayState) => c.states.push(s))
  const r = (await c.send(C2S.hello, { role: 'display', ...(options.display ? { display: options.display } : {}) })) as unknown as
    | DisplayWelcome
    | { ok: false; error: string }
    | null
  if (!r?.ok) {
    c.socket.disconnect()
    throw Object.assign(new Error(`display refused: ${r ? r.error : 'no reply'}`), { code: r ? r.error : 'no-reply' })
  }
  c.welcome = r
  return c
}

/** A browser that holds a hosting grant: its cookie ("name=value"), the token that goes with it, and its Origin. */
export interface TrustedPhone {
  cookie: string
  csrf: string
  origin: string
}

/** A request as our own pages send it. */
export async function pagePost(
  url: string,
  path: string,
  body: unknown,
  o: { origin: string; cookie?: string; csrf?: string; headers?: Record<string, string> },
): Promise<{ status: number; body: Record<string, unknown>; setCookie: string | null }> {
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: o.origin,
      'X-Dunce-Derby': '1',
      ...(o.cookie ? { Cookie: o.cookie } : {}),
      ...(o.csrf ? { 'X-Csrf-Token': o.csrf } : {}),
      ...o.headers,
    },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, setCookie: res.headers.get('set-cookie') }
}

/** Unlocks hosting with the key. */
export async function unlockPhone(url: string, key: string, origin: string, remember = false): Promise<TrustedPhone> {
  const r = await pagePost(url, '/api/host/unlock', { key, remember }, { origin })
  if (r.status !== 200 || !r.setCookie) throw new Error(`unlock refused (${r.status}): ${String(r.body.message)}`)
  return { cookie: r.setCookie.split(';')[0] as string, csrf: String(r.body.csrf), origin }
}

/** "Open lobby" on the TV that shows `code`; `name` null runs the show without a seat. */
export function openLobby(url: string, code: string, phone: TrustedPhone, name: string | null) {
  return pagePost(url, `/api/pair/${code}/open`, { playing: name !== null, name }, phone)
}

export interface PartyHostClient extends ViewerClient {
  /** Show results, or the next round, or the final scores: whatever the moment calls for (waits out the pause between two steps). */
  advance(): Promise<Reply | null>
}

/** The host's phone of a party. */
export async function openPartyHost(url: string, room: string, phone: TrustedPhone, options: ClientOptions = {}): Promise<PartyHostClient> {
  const c = (await openClient<Snapshot>(url, '', {
    ...options,
    headers: { Cookie: phone.cookie, Origin: phone.origin, ...options.headers },
  })) as PartyHostClient
  const r = (await c.send(C2S.hello, { role: 'host', room, csrf: phone.csrf })) as HelloReply | null
  if (!r?.ok) {
    c.socket.disconnect()
    throw Object.assign(new Error(`host refused: ${r && !r.ok ? r.error : 'no reply'}`), { code: r && !r.ok ? r.error : 'no-reply' })
  }
  c.advance = async () => {
    for (let i = 0; i < 60; i++) {
      const g = c.last?.game
      if (!g?.round) return null
      const ref = { game: g.id, played: g.round.played }
      const reply = await c.send(c.last?.phase === 'round-closed' ? C2S.reveal : C2S.next, ref)
      if (!reply || reply.ok || reply.error !== 'too-soon') return reply
      await sleep(100)
    }
    return null
  }
  return c
}

/** A guest: joins and gives a name. */
export async function joinParty(url: string, room: string, token: string, name: string, options: ClientOptions = {}): Promise<ViewerClient> {
  const c = await joinViewer(url, room, token, options)
  const r = await c.send(C2S.name, { name })
  if (!r?.ok) {
    c.socket.disconnect()
    throw Object.assign(new Error(`no seat: ${r && !r.ok ? r.error : 'no reply'}`), { code: r && !r.ok ? r.error : 'no-reply' })
  }
  return c
}

/** POST /api/rooms with the organizer token. */
export async function createRoom(
  url: string,
  organizerToken: string,
  mode: RoomMode,
  /** A game id, or the room's setup (preset, playlist, names). */
  game?: string | { preset?: 'stream' | 'party'; playlist?: string[]; names?: boolean },
): Promise<{ room: string; secret: string; mode: RoomMode; publicUrl: string | null }> {
  const res = await fetch(`${url}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ organizerToken, mode, ...(typeof game === 'string' ? { game } : (game ?? {})) }),
  })
  const data = (await res.json()) as { ok: boolean; room: string; secret: string; mode: RoomMode; publicUrl: string | null; message?: string }
  if (!data.ok) throw new Error(`room creation refused (${res.status}): ${data.message ?? ''}`)
  return data
}

export type ViewerClient = Client<Snapshot>
export type StageClient = Client<StageSnapshot>

export interface HostClient extends Client<ControlSnapshot> {
  session: string
  /** Reveal the closed round, or open the next one: whatever the moment calls for (retries the cooldown). */
  advance(): Promise<Reply | null>
  start(): Promise<Reply | null>
  playAgain(): Promise<Reply | null>
  /** The Host's final submission for the open round (any game). */
  submit(submission: unknown): Promise<Reply<{ played: number; locked: unknown }> | null>
  /** Half Baked's cut, answered as `{ ok, played, position }`. */
  cut(position: number): Promise<Reply<{ played: number; position: number }> | null>
}

export async function joinViewer(url: string, room: string, token: string, options: ClientOptions & { bot?: boolean } = {}): Promise<ViewerClient> {
  const c = await openClient<Snapshot>(url, token, options)
  const r = (await c.send(C2S.hello, { role: 'viewer', token, room, ...(options.bot ? { bot: true } : {}) })) as HelloReply | null
  if (!r?.ok) {
    c.socket.disconnect()
    throw Object.assign(new Error(`viewer could not join: ${r && !r.ok ? r.error : 'no reply'}`), { code: r && !r.ok ? r.error : 'no-reply' })
  }
  return c
}

export async function openStage(url: string, room: string, options: ClientOptions = {}): Promise<StageClient> {
  const c = await openClient<StageSnapshot>(url, '', options)
  const r = (await c.send(C2S.hello, { role: 'stage', room })) as HelloReply | null
  if (!r?.ok) throw new Error(`stage could not connect: ${r && !r.ok ? r.error : 'no reply'}`)
  return c
}

/** The Host's control: exchanges `secret` (or reuses `session`) for a controller session. */
export async function openHost(
  url: string,
  room: string,
  cred: { secret?: string; session?: string; token?: string },
  options: ClientOptions = {},
): Promise<HostClient> {
  const token = cred.token ?? tokenFrom(createRng(Date.now() >>> 0))
  const c = (await openClient<ControlSnapshot>(url, token, options)) as HostClient
  const r = (await c.send(C2S.hello, {
    role: 'control',
    room,
    token,
    ...(cred.secret ? { secret: cred.secret } : {}),
    ...(cred.session ? { session: cred.session } : {}),
  })) as HelloReply | null
  if (!r?.ok || !r.session) {
    c.socket.disconnect()
    throw Object.assign(new Error(`control refused: ${r && !r.ok ? r.error : 'no reply'}`), { code: r && !r.ok ? r.error : 'no-reply' })
  }
  c.session = r.session
  const retry = async (fn: () => Promise<Reply | null>): Promise<Reply | null> => {
    for (let i = 0; i < 60; i++) {
      const reply = await fn()
      if (!reply || reply.ok || reply.error !== 'too-soon') return reply
      await sleep(100)
    }
    return null
  }
  c.advance = () =>
    retry(async () => {
      const s = c.last
      const g = s?.game
      const r = g?.round
      if (!s || !g || !r) return null
      if (s.phase === 'round-closed' || s.phase === 'final-closed') return c.send(C2S.reveal, { game: g.id, played: r.played })
      if (s.phase === 'revealed') return c.send(C2S.next, { game: g.id, played: r.played })
      return { ok: false, error: 'wrong-phase' } as Reply
    })
  c.start = () => c.send(C2S.start)
  c.playAgain = () => retry(async () => (c.last?.game ? c.send(C2S.playAgain, { game: c.last.game.id }) : null))
  c.submit = async (submission) => {
    const r = c.last?.game?.round
    if (!r) return null
    return c.send<{ played: number; locked: unknown }>(C2S.submit, { played: r.played, submission })
  }
  c.cut = async (position) => cutReply(await c.submit({ position }))
  return c
}

/** A submit reply in the shape Half Baked's tests use: `{ ok: true, played, position }`. */
export function cutReply(r: Reply<{ played: number; locked: unknown }> | null): Reply<{ played: number; position: number }> | null {
  if (!r) return null
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, played: r.played, position: (r.locked as { position: number }).position }
}

/** Sends a Half Baked cut as a viewer (`{ played, submission: { position } }`), answered as `cutReply`. */
export async function sendCut(c: Client<unknown>, played: number, position: number): Promise<Reply<{ played: number; position: number }> | null> {
  return cutReply(await c.send<{ played: number; locked: unknown }>(C2S.submit, { played, submission: { position } }))
}

export interface DriveOptions {
  /** Games to play: the first started with Start, the rest with Play again. */
  games: number
  /** Where the Host cuts in a round (a column boundary), or null to miss it. */
  cut(s: ControlSnapshot): number | null
  /** Waits for a phase this long at most. */
  timeoutMs?: number
  /** Called after every reveal. */
  onReveal?(s: ControlSnapshot): void | Promise<void>
}

/** Plays the Host's side through the control credential: start, cut, reveal, next, play again. */
export async function driveHost(host: HostClient, o: DriveOptions): Promise<void> {
  const ms = o.timeoutMs ?? 60_000
  for (let game = 0; game < o.games; game++) {
    const started = game === 0 ? await host.start() : await host.playAgain()
    if (!started?.ok) throw new Error(`could not start game ${game + 1}: ${started && !started.ok ? started.error : 'no reply'}`)
    for (;;) {
      const open = await host.until((s) => s.phase === 'round-open' || s.phase === 'final-open', ms)
      const position = o.cut(open)
      if (position !== null) await host.cut(position)
      await host.until((s) => s.phase === 'round-closed' || s.phase === 'final-closed', ms)
      await host.advance()
      const shown = await host.until((s) => s.phase === 'revealed' || s.phase === 'finished', ms)
      await o.onReveal?.(shown)
      if (shown.phase === 'finished') break
      await host.advance()
      // Points: after the last round's reveal come the final standings.
      const after = await host.until((s) => s.phase === 'round-open' || s.phase === 'final-open' || s.phase === 'finished', ms)
      if (after.phase === 'finished') {
        await o.onReveal?.(after)
        break
      }
    }
  }
}
