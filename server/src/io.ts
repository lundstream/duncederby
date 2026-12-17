/**
 * The socket layer: turns socket.io messages into room actions and sends snapshots back.
 *
 * One socket is one browser tab, of one of these kinds:
 * - viewer: identified by a device token kept in browser storage; the same token in the same room
 *   is the same player, so a reload keeps the place and the confirmed cut. The newest tab of a
 *   device wins; the older one is told ('kicked' with 'replaced').
 * - stage: the browser source on stream. No input, no identity; gets the public snapshot.
 * - control: the Host's private controls, bound to a controller session (control-auth.ts). Every
 *   privileged message is checked against the room's sessions when it arrives, so a revoked
 *   session stops working at once, not at the next page load.
 * - host: the phone of a party opened from a TV. It is authorized by the hosting grant in its
 *   cookie (host-grants.ts), the token that goes with it, and the room being its own; the grant is
 *   asked for again at every message. The newest tab wins.
 * - display: a TV that waits to be set up, in no room. It can ask for a new code and stop waiting,
 *   nothing else. When its party is opened, the same socket becomes that room's stage.
 *
 * No request of a page elsewhere reaches a socket, by long polling or by upgrade (origin.ts), and one
 * that carries a hosting cookie must name this server's exact origin.
 *
 * Every message counts against a per-connection token bucket; a connection that keeps flooding is
 * closed. Snapshots are batched: the room asks for an update, and one flush per tick sends each
 * affected client one snapshot.
 */
import {
  C2S,
  type ControlHello,
  type DisplayHello,
  type DisplayState,
  type DisplayWelcome,
  type HostHello,
  type ActMessage,
  type SubmitMessage,
  type ErrorCode,
  type GameRef,
  type Progress,
  type RoundRef,
  S2C,
  type StageHello,
  type ViewerHello,
  isToken,
} from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import type { Server, Socket } from 'socket.io'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { hasDevTools } from './app-env.ts'
import type { ServerConfig } from './config.ts'
import type { Display, Displays } from './displays.ts'
import type { HostGrants } from './host-grants.ts'
import { hostCookieName } from './hosting.ts'
import { cookieOf, fromElsewhere, isOwnOrigin } from './origin.ts'
import { TokenBucket } from './rate-limit.ts'
import type { Player, Room } from './room.ts'
import type { RoomRegistry } from './rooms.ts'

type Ack = (reply: unknown) => void

type Session =
  | { kind: 'viewer'; room: Room; player: Player }
  | { kind: 'stage'; room: Room }
  | { kind: 'control'; room: Room; session: string }
  | { kind: 'host'; room: Room; grant: string }
  | { kind: 'display'; room: null; display: Display }

/** What the socket layer needs of "Start a party" (hosting.ts). */
export interface PartyStart {
  grants: HostGrants
  displays: Displays
  /** The games of the pack, or null when this server cannot start a party. */
  games: string[] | null
}

/** What the HTTP side tells the sockets. */
export interface SocketLayer {
  /** A hosting grant ended: its phones are told and closed. */
  revoked(grant: string): void
}

interface LiveRoom {
  viewers: Map<string, Socket>
  stages: Set<Socket>
  /** Control socket -> its controller session. */
  controls: Map<Socket, string>
  /** The host's phone of a party, and its grant. */
  host: { socket: Socket; grant: string } | null
}

/** How often the live cut counter may update during a round. */
const PROGRESS_EVERY_MS = 200

export function attachGame(io: Server, registry: RoomRegistry, config: ServerConfig, start: PartyStart): SocketLayer {
  const { grants, displays } = start
  const hostCookie = hostCookieName(config)

  // Runs for every long-polling request and every upgrade, not only for the first one of a connection.
  io.engine.use((req: IncomingMessage, _res: ServerResponse, next: (err?: Error) => void) => {
    const { headers } = req
    const changes = req.method === 'POST' || headers.upgrade !== undefined
    const hosting = cookieOf(headers.cookie, hostCookie) !== null
    const wrongHost = hosting && (headers.origin === undefined ? changes : !isOwnOrigin(headers, config.publicUrl))
    next(wrongHost || fromElsewhere(headers, config.publicUrl, true) ? new Error('wrong origin') : undefined)
  })

  const lives = new Map<string, LiveRoom>()
  const wired = new WeakSet<Room>()

  function liveOf(room: Room): LiveRoom {
    let l = lives.get(room.code)
    if (!l) {
      l = { viewers: new Map(), stages: new Set(), controls: new Map(), host: null }
      lives.set(room.code, l)
    }
    return l
  }

  function wire(room: Room): void {
    if (wired.has(room)) return
    wired.add(room)
    const live = liveOf(room)
    let pendingAll = false
    let pendingPublic = false
    const pendingIds = new Set<string>()
    let flushScheduled = false
    let progressTimer: NodeJS.Timeout | null = null

    const flush = (): void => {
      flushScheduled = false
      const ids = pendingAll ? [...live.viewers.keys()] : [...pendingIds]
      const publicToo = pendingAll || pendingPublic
      pendingAll = false
      pendingPublic = false
      pendingIds.clear()
      for (const [id, snap] of room.snapshotsFor(ids)) live.viewers.get(id)?.emit(S2C.state, snap)
      if (!publicToo) return
      if (live.stages.size) {
        const s = room.stageSnapshot()
        for (const socket of live.stages) socket.emit(S2C.state, s)
      }
      if (live.controls.size) {
        const c = room.controlSnapshot(live.controls.size)
        for (const socket of live.controls.keys()) socket.emit(S2C.state, c)
      }
      live.host?.socket.emit(S2C.state, room.snapshotFor(room.host.id))
    }
    const schedule = (): void => {
      if (flushScheduled) return
      flushScheduled = true
      setImmediate(flush)
    }
    room.listener = {
      all() {
        pendingAll = true
        schedule()
      },
      players(ids) {
        for (const id of ids) pendingIds.add(id)
        schedule()
      },
      public() {
        pendingPublic = true
        schedule()
      },
      progress() {
        if (progressTimer) return
        progressTimer = setTimeout(() => {
          progressTimer = null
          const p: Progress = room.progress()
          for (const socket of live.stages) socket.emit(S2C.progress, p)
          for (const socket of live.controls.keys()) socket.emit(S2C.progress, p)
          live.host?.socket.emit(S2C.progress, p)
        }, PROGRESS_EVERY_MS)
      },
    }
  }

  const close = (s: Socket, error: ErrorCode): void => {
    s.emit(S2C.kicked, { error })
    s.disconnect(true)
  }

  // A room that expired, or a party its host ended: tell its clients and close their connections.
  registry.onRemove = (room, reason) => {
    const live = lives.get(room.code)
    lives.delete(room.code)
    if (!live) return
    const sockets = [...live.viewers.values(), ...live.stages, ...live.controls.keys(), ...(live.host ? [live.host.socket] : [])]
    for (const s of sockets) close(s, reason === 'ended' ? 'ended' : 'no-room')
  }

  io.on('connection', (socket) => {
    const bucket = new TokenBucket(config.messageBurst, config.messagesPerSecond)
    let drops = 0
    let session: Session | null = null

    const fail = (error: ErrorCode): { ok: false; error: ErrorCode } => ({ ok: false, error })

    /** Wraps a handler: rate limit, a reply for every message, no exception escapes. */
    const on = (event: string, handler: (payload: unknown) => unknown): void => {
      socket.on(event, (...args: unknown[]) => {
        const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as Ack) : null
        if (!bucket.take()) {
          drops++
          ack?.(fail('rate-limited'))
          if (drops > config.maxDrops) socket.disconnect(true)
          return
        }
        let reply: unknown
        try {
          reply = handler(args[0])
        } catch (e) {
          console.error(`[io] ${event} failed:`, e)
          reply = fail('bad-request')
        }
        if (session?.room && (reply as { ok?: boolean } | null)?.ok) session.room.touch()
        ack?.(reply)
      })
    }

    const findRoom = (code: unknown): Room | undefined => {
      const c = normalizeRoomCode(code)
      return c ? registry.get(c) : undefined
    }

    const welcome = (room: Room, you: string | null, extra: Record<string, unknown> = {}) => ({
      ok: true,
      room: room.code,
      you,
      mode: room.mode,
      publicUrl: config.publicUrl,
      preset: room.preset,
      format: room.format,
      names: room.names,
      ...extra,
    })

    /** The hosting grant this connection was opened with, if it still stands. */
    const hostGrant = () => grants.check(cookieOf(socket.handshake.headers.cookie, hostCookie))

    const helloViewer = (msg: Partial<ViewerHello>): unknown => {
      if (!isToken(msg.token) || (msg.bot !== undefined && typeof msg.bot !== 'boolean')) return fail('bad-request')
      const room = findRoom(msg.room)
      if (!room) return fail('no-room')
      // The phone that opened this party: it comes back as its host, never as a guest of its own party.
      if (room.party && hostGrant()?.id === room.party.grant) return fail('host-phone')
      const joined = room.join(msg.token, config.maxRoomPlayers, { bot: msg.bot === true })
      if (!joined.ok) return joined
      wire(room)
      const live = liveOf(room)
      const player = joined.player
      const previous = live.viewers.get(player.id)
      if (previous && previous.id !== socket.id) {
        previous.emit(S2C.kicked, { error: 'replaced' })
        previous.disconnect(true)
      }
      live.viewers.set(player.id, socket)
      session = { kind: 'viewer', room, player }
      room.setConnected(player, true)
      room.listener?.players([player.id])
      // A party asks for a name by its seats, which the first snapshot tells.
      return welcome(room, player.id, room.names && !room.party && player.name === null ? { needsName: true } : {})
    }

    const helloStage = (msg: Partial<StageHello>): unknown => {
      const room = findRoom(msg.room)
      if (!room) return fail('no-room')
      wire(room)
      const live = liveOf(room)
      if (live.stages.size >= config.maxStagesPerRoom) return fail('too-many-stages')
      live.stages.add(socket)
      session = { kind: 'stage', room }
      room.touch()
      room.listener?.public()
      return welcome(room, null)
    }

    const helloControl = (msg: Partial<ControlHello>): unknown => {
      if (!isToken(msg.token)) return fail('bad-request')
      const room = findRoom(msg.room)
      if (!room) return fail('no-room')
      let controllerSession: string
      if (msg.session !== undefined && room.control.hasSession(msg.session)) controllerSession = msg.session
      else if (msg.secret !== undefined && room.control.checkSecret(msg.secret)) controllerSession = room.control.createSession()
      else return fail('not-host')
      wire(room)
      const live = liveOf(room)
      if (live.controls.size >= config.maxControlsPerRoom) return fail('too-many-controls')
      room.registerHostDevice(msg.token)
      live.controls.set(socket, controllerSession)
      session = { kind: 'control', room, session: controllerSession }
      room.setConnected(room.host, true)
      room.listener?.public()
      return welcome(room, room.host.id, { session: controllerSession })
    }

    const helloHost = (msg: Partial<HostHello>): unknown => {
      if (typeof msg.csrf !== 'string') return fail('bad-request')
      const grant = hostGrant()
      if (!grant || !grants.checkCsrf(grant.id, msg.csrf)) return fail('not-trusted')
      const room = findRoom(msg.room)
      if (!room) return fail('no-room')
      // A grant controls the parties it opened. Not another phone's, and never a Stream room.
      if (room.party?.grant !== grant.id) return fail('not-host')
      wire(room)
      const live = liveOf(room)
      const previous = live.host?.socket
      live.host = { socket, grant: grant.id }
      if (previous && previous.id !== socket.id) close(previous, 'replaced')
      session = { kind: 'host', room, grant: grant.id }
      room.setConnected(room.host, true)
      room.listener?.public()
      return welcome(room, room.host.id)
    }

    /** The waiting TV of this socket, as long as it waits. */
    let waiting: Display | null = null

    /** What a waiting TV is told. When its party is opened, this socket is that room's stage from here on. */
    const onDisplay = (state: DisplayState): void => {
      if (state.status === 'paired' && !becomeStage(state.room)) return
      socket.emit(S2C.display, state)
    }

    const becomeStage = (code: string): boolean => {
      const room = registry.get(code)
      if (!room) return false
      wire(room)
      liveOf(room).stages.add(socket)
      session = { kind: 'stage', room }
      room.touch()
      room.listener?.public()
      return true
    }

    const helloDisplay = (msg: Partial<DisplayHello>): unknown => {
      if (!start.games) return fail('not-offered')
      const back = displays.resume(msg.display, onDisplay)
      const opened = back ? { display: back, credential: msg.display as string } : displays.open(onDisplay)
      if (!opened) return fail('busy')
      waiting = opened.display
      session = { kind: 'display', room: null, display: opened.display }
      let state = displays.stateOf(opened.display)
      if (state.status === 'paired' && !becomeStage(state.room)) state = { status: 'expired' }
      return { ok: true, display: opened.credential, state, publicUrl: config.publicUrl, games: start.games } satisfies DisplayWelcome
    }

    on(C2S.hello, (payload) => {
      if (session) return fail('bad-request')
      const msg = payload as { role?: unknown } | undefined
      if (!msg || typeof msg !== 'object') return fail('bad-request')
      if (msg.role === 'viewer') return helloViewer(msg as Partial<ViewerHello>)
      if (msg.role === 'stage') return helloStage(msg as Partial<StageHello>)
      if (msg.role === 'control') return helloControl(msg as Partial<ControlHello>)
      if (msg.role === 'host') return helloHost(msg as Partial<HostHello>)
      if (msg.role === 'display') return helloDisplay(msg as Partial<DisplayHello>)
      return fail('bad-request')
    })

    /** A privileged action: only a control socket whose session is still valid right now. */
    const asControl =
      (action: (room: Room, payload: unknown, s: { session: string }) => unknown) =>
      (payload: unknown): unknown => {
        if (!session) return fail('not-joined')
        if (session.kind !== 'control') return fail('not-host')
        if (!session.room.control.hasSession(session.session)) return fail('revoked')
        return action(session.room, payload, session)
      }

    /** A party action of its host's phone; the grant must still stand right now. */
    const asPartyHost =
      (action: (room: Room, payload: unknown) => unknown) =>
      (payload: unknown): unknown => {
        if (!session) return fail('not-joined')
        if (session.kind !== 'host') return fail('not-host')
        if (!grants.stands(session.grant)) return fail('not-trusted')
        return action(session.room, payload)
      }

    /** What the host does in every kind of room, from whichever of the two surfaces it has. */
    const asHost =
      (action: (room: Room, payload: unknown) => unknown) =>
      (payload: unknown): unknown =>
        session?.kind === 'host' ? asPartyHost(action)(payload) : asControl(action)(payload)

    const roundRef = (payload: unknown): RoundRef | null => {
      const m = payload as Partial<RoundRef> | undefined
      return m && typeof m.game === 'string' && Number.isInteger(m.played) ? (m as RoundRef) : null
    }

    on(
      C2S.start,
      asHost((room) => room.start()),
    )
    on(
      C2S.reveal,
      asHost((room, payload) => {
        const ref = roundRef(payload)
        return ref ? room.reveal(ref.game, ref.played) : fail('bad-request')
      }),
    )
    on(
      C2S.next,
      asHost((room, payload) => {
        const ref = roundRef(payload)
        return ref ? room.next(ref.game, ref.played) : fail('bad-request')
      }),
    )
    on(
      C2S.playAgain,
      asHost((room, payload) => {
        const m = payload as Partial<GameRef> | undefined
        return m && typeof m.game === 'string' ? room.playAgain(m.game) : fail('bad-request')
      }),
    )
    on(
      C2S.revoke,
      asControl((room, _payload, s) => {
        const secret = room.control.revoke(s.session)
        const live = liveOf(room)
        for (const [other, otherSession] of [...live.controls]) {
          if (otherSession === s.session) continue
          other.emit(S2C.kicked, { error: 'revoked' })
          other.disconnect(true)
        }
        room.listener?.public()
        return { ok: true, secret }
      }),
    )

    // Rooms with names: a viewer gives a name (plain text, at most 12 characters, never logged).
    on(C2S.name, (payload) => {
      if (!session) return fail('not-joined')
      if (session.kind !== 'viewer') return fail('bad-request')
      return session.room.setName(session.player, (payload as { name?: unknown } | undefined)?.name)
    })

    // Party: the organizer plays too (with a name) or stops playing, from the control page.
    on(
      C2S.playToo,
      asControl((room, payload) => room.setHostPlays((payload as { name?: unknown } | undefined)?.name ?? null)),
    )

    // Developer tools (app-env.ts): on play these two actions do not exist for anyone.
    const dev = hasDevTools(config)
    const notOffered = (): unknown => fail('not-offered')
    // Rehearsal rooms: test bots that run inside the server.
    on(
      C2S.addBots,
      dev ? asHost((room, payload) => room.addServerBots((payload as { count?: unknown } | undefined)?.count, config.maxRoomPlayers)) : notOffered,
    )

    // Try rooms: the session starts over from the same seed.
    on(
      C2S.tryAgain,
      dev
        ? asControl((room, payload) => {
            const m = payload as Partial<GameRef> | undefined
            return m && typeof m.game === 'string' ? room.tryAgain(m.game) : fail('bad-request')
          })
        : notOffered,
    )

    // The host ends the party for everyone. The answer goes out first; the room is gone right after it.
    on(
      C2S.endParty,
      asPartyHost((room) => {
        setImmediate(() => registry.end(room))
        return { ok: true }
      }),
    )

    // A waiting TV: a new code once the old one is over, and Cancel.
    on(C2S.newCode, () => {
      if (session?.kind !== 'display') return fail('bad-request')
      return displays.renew(session.display) ? { ok: true, state: displays.stateOf(session.display) } : fail('busy')
    })
    on(C2S.cancelDisplay, () => {
      if (session?.kind !== 'display') return fail('bad-request')
      displays.cancel(session.display)
      return { ok: true }
    })

    on(C2S.act, (payload) => {
      if (!session) return fail('not-joined')
      const msg = payload as Partial<ActMessage> | undefined
      if (!msg || !Number.isInteger(msg.played) || !('action' in msg)) return fail('bad-request')
      if (session.kind === 'viewer') return session.room.act(session.player.id, msg.played as number, msg.action)
      if (session.kind === 'control') {
        if (!session.room.control.hasSession(session.session)) return fail('revoked')
        return session.room.act(session.room.host.id, msg.played as number, msg.action)
      }
      if (session.kind === 'host') return asPartyHost((room) => room.act(room.host.id, msg.played as number, msg.action))(null)
      return fail('not-playing')
    })

    on(C2S.submit, (payload) => {
      if (!session) return fail('not-joined')
      const msg = payload as Partial<SubmitMessage> | undefined
      if (!msg || !Number.isInteger(msg.played) || !('submission' in msg)) return fail('bad-request')
      if (session.kind === 'viewer') return session.room.submit(session.player.id, msg.played as number, msg.submission)
      if (session.kind === 'control') {
        if (!session.room.control.hasSession(session.session)) return fail('revoked')
        return session.room.submit(session.room.host.id, msg.played as number, msg.submission)
      }
      if (session.kind === 'host') return asPartyHost((room) => room.submit(room.host.id, msg.played as number, msg.submission))(null)
      return fail('not-playing')
    })

    socket.on('disconnect', () => {
      const s = session
      if (waiting) displays.leave(waiting, onDisplay)
      if (!s?.room) return
      const live = lives.get(s.room.code)
      if (!live) return
      if (s.kind === 'viewer') {
        if (live.viewers.get(s.player.id)?.id !== socket.id) return
        live.viewers.delete(s.player.id)
        s.room.setConnected(s.player, false)
      } else if (s.kind === 'stage') {
        live.stages.delete(socket)
      } else if (s.kind === 'host') {
        if (live.host?.socket.id !== socket.id) return
        live.host = null
        s.room.setConnected(s.room.host, false)
      } else {
        live.controls.delete(socket)
        if (live.controls.size === 0) s.room.setConnected(s.room.host, false)
        else s.room.listener?.public()
      }
    })
  })

  return {
    revoked(grant) {
      for (const live of lives.values()) if (live.host?.grant === grant) close(live.host.socket, 'not-trusted')
    },
  }
}
