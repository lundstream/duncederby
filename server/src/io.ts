/**
 * The socket layer: turns socket.io messages into room actions and sends snapshots back.
 *
 * One socket is one browser tab, of one of three kinds:
 * - viewer: identified by a device token kept in browser storage; the same token in the same room
 *   is the same player, so a reload keeps the place and the confirmed cut. The newest tab of a
 *   device wins; the older one is told ('kicked' with 'replaced').
 * - stage: the browser source on stream. No input, no identity; gets the public snapshot.
 * - control: the Host's private controls, bound to a controller session (control-auth.ts). Every
 *   privileged message is checked against the room's sessions when it arrives, so a revoked
 *   session stops working at once, not at the next page load.
 *
 * Every message counts against a per-connection token bucket; a connection that keeps flooding is
 * closed. Snapshots are batched: the room asks for an update, and one flush per tick sends each
 * affected client one snapshot.
 */
import {
  C2S,
  type ControlHello,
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
import type { ServerConfig } from './config.ts'
import { TokenBucket } from './rate-limit.ts'
import type { Player, Room } from './room.ts'
import type { RoomRegistry } from './rooms.ts'

type Ack = (reply: unknown) => void

type Session = { kind: 'viewer'; room: Room; player: Player } | { kind: 'stage'; room: Room } | { kind: 'control'; room: Room; session: string }

interface LiveRoom {
  viewers: Map<string, Socket>
  stages: Set<Socket>
  /** Control socket -> its controller session. */
  controls: Map<Socket, string>
}

/** How often the live cut counter may update during a round. */
const PROGRESS_EVERY_MS = 200

export function attachGame(io: Server, registry: RoomRegistry, config: ServerConfig): void {
  const lives = new Map<string, LiveRoom>()
  const wired = new WeakSet<Room>()

  function liveOf(room: Room): LiveRoom {
    let l = lives.get(room.code)
    if (!l) {
      l = { viewers: new Map(), stages: new Set(), controls: new Map() }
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
        }, PROGRESS_EVERY_MS)
      },
    }
  }

  // An expired room: tell its clients and close their connections.
  registry.onRemove = (room) => {
    const live = lives.get(room.code)
    lives.delete(room.code)
    if (!live) return
    const sockets = [...live.viewers.values(), ...live.stages, ...live.controls.keys()]
    for (const s of sockets) {
      s.emit(S2C.kicked, { error: 'no-room' })
      s.disconnect(true)
    }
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
        if (session && (reply as { ok?: boolean } | null)?.ok) session.room.touch()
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

    const helloViewer = (msg: Partial<ViewerHello>): unknown => {
      if (!isToken(msg.token) || (msg.bot !== undefined && typeof msg.bot !== 'boolean')) return fail('bad-request')
      const room = findRoom(msg.room)
      if (!room) return fail('no-room')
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
      return welcome(room, player.id, room.names && player.name === null ? { needsName: true } : {})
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

    on(C2S.hello, (payload) => {
      if (session) return fail('bad-request')
      const msg = payload as { role?: unknown } | undefined
      if (!msg || typeof msg !== 'object') return fail('bad-request')
      if (msg.role === 'viewer') return helloViewer(msg as Partial<ViewerHello>)
      if (msg.role === 'stage') return helloStage(msg as Partial<StageHello>)
      if (msg.role === 'control') return helloControl(msg as Partial<ControlHello>)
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

    const roundRef = (payload: unknown): RoundRef | null => {
      const m = payload as Partial<RoundRef> | undefined
      return m && typeof m.game === 'string' && Number.isInteger(m.played) ? (m as RoundRef) : null
    }

    on(
      C2S.start,
      asControl((room) => room.start()),
    )
    on(
      C2S.reveal,
      asControl((room, payload) => {
        const ref = roundRef(payload)
        return ref ? room.reveal(ref.game, ref.played) : fail('bad-request')
      }),
    )
    on(
      C2S.next,
      asControl((room, payload) => {
        const ref = roundRef(payload)
        return ref ? room.next(ref.game, ref.played) : fail('bad-request')
      }),
    )
    on(
      C2S.playAgain,
      asControl((room, payload) => {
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

    // Rehearsal rooms: test bots that run inside the server.
    on(
      C2S.addBots,
      asControl((room, payload) => room.addServerBots((payload as { count?: unknown } | undefined)?.count, config.maxRoomPlayers)),
    )

    // Try rooms: the session starts over from the same seed.
    on(
      C2S.tryAgain,
      asControl((room, payload) => {
        const m = payload as Partial<GameRef> | undefined
        return m && typeof m.game === 'string' ? room.tryAgain(m.game) : fail('bad-request')
      }),
    )

    on(C2S.act, (payload) => {
      if (!session) return fail('not-joined')
      const msg = payload as Partial<ActMessage> | undefined
      if (!msg || !Number.isInteger(msg.played) || !('action' in msg)) return fail('bad-request')
      if (session.kind === 'viewer') return session.room.act(session.player.id, msg.played as number, msg.action)
      if (session.kind === 'control') {
        if (!session.room.control.hasSession(session.session)) return fail('revoked')
        return session.room.act(session.room.host.id, msg.played as number, msg.action)
      }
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
      return fail('not-playing')
    })

    socket.on('disconnect', () => {
      const s = session
      if (!s) return
      const live = lives.get(s.room.code)
      if (!live) return
      if (s.kind === 'viewer') {
        if (live.viewers.get(s.player.id)?.id !== socket.id) return
        live.viewers.delete(s.player.id)
        s.room.setConnected(s.player, false)
      } else if (s.kind === 'stage') {
        live.stages.delete(socket)
      } else {
        live.controls.delete(socket)
        if (live.controls.size === 0) s.room.setConnected(s.room.host, false)
        else s.room.listener?.public()
      }
    })
  })
}
