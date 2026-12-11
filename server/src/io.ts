/**
 * The socket layer: turns socket.io messages into room actions and sends snapshots back.
 *
 * One socket is one browser tab. A tab identifies its device with a token kept in browser storage;
 * the same token in the same room is the same player, so a reload keeps the player's place and
 * confirmed cut. If a second tab of the same device connects, the newest wins and the older one is
 * told so ('kicked' with 'replaced').
 *
 * Every message counts against a per-connection token bucket; a connection that keeps flooding is
 * closed. Snapshots are batched: the room asks for an update, and one flush per tick sends each
 * affected player one snapshot.
 */
import { C2S, type CutMessage, type ErrorCode, type HelloMessage, type Progress, S2C, isToken } from '@duncederby/shared/protocol.ts'
import { normalizeRoomCode } from '@duncederby/shared/room-code.ts'
import type { Server, Socket } from 'socket.io'
import type { ServerConfig } from './config.ts'
import { TokenBucket } from './rate-limit.ts'
import type { Player, Room } from './room.ts'
import type { RoomRegistry } from './rooms.ts'

type Ack = (reply: unknown) => void

interface Session {
  room: Room
  player: Player
}

/** How often the Host's cut counter may update during a round. */
const PROGRESS_EVERY_MS = 200

export function attachGame(io: Server, registry: RoomRegistry, config: ServerConfig): void {
  /** The live socket of each player, by `${room}:${player}`. */
  const live = new Map<string, Socket>()
  const key = (room: Room, player: Player): string => `${room.code}:${player.id}`
  const wired = new WeakSet<Room>()

  function wire(room: Room): void {
    if (wired.has(room)) return
    wired.add(room)
    let pendingAll = false
    const pendingIds = new Set<string>()
    let flushScheduled = false
    let progressTimer: NodeJS.Timeout | null = null

    const flush = (): void => {
      flushScheduled = false
      const ids = pendingAll ? [...room.allPlayers()].map((p) => p.id) : [...pendingIds]
      pendingAll = false
      pendingIds.clear()
      const snaps = room.snapshotsFor(ids)
      for (const [id, snap] of snaps) {
        const p = room.player(id)
        if (!p) continue
        live.get(key(room, p))?.emit(S2C.state, snap)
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
      some(ids) {
        for (const id of ids) pendingIds.add(id)
        schedule()
      },
      progress() {
        if (progressTimer) return
        progressTimer = setTimeout(() => {
          progressTimer = null
          const p: Progress = room.progress()
          live.get(key(room, room.host))?.emit(S2C.progress, p)
        }, PROGRESS_EVERY_MS)
      },
    }
  }

  io.on('connection', (socket) => {
    const bucket = new TokenBucket(config.messageBurst, config.messagesPerSecond)
    const creations = new TokenBucket(config.roomsPerConnection, 1 / 60)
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
        ack?.(reply)
      })
    }

    const bind = (room: Room, player: Player): void => {
      wire(room)
      const k = key(room, player)
      const previous = live.get(k)
      if (previous && previous.id !== socket.id) {
        previous.emit(S2C.kicked, { error: 'replaced' })
        previous.disconnect(true)
      }
      live.set(k, socket)
      session = { room, player }
      room.setConnected(player, true)
      room.listener?.some([player.id, room.host.id])
    }

    on(C2S.hello, (payload) => {
      const msg = payload as Partial<HelloMessage> | undefined
      if (session) return fail('bad-request')
      if (!msg || !isToken(msg.token) || (msg.role !== 'host' && msg.role !== 'viewer')) return fail('bad-request')
      if (msg.role === 'host') {
        if (msg.room === undefined) {
          if (!creations.take()) return fail('rate-limited')
          const room = registry.create(msg.token)
          if (!room) return fail('too-many-rooms')
          bind(room, room.host)
          return { ok: true, room: room.code, you: room.host.id }
        }
        const code = normalizeRoomCode(msg.room)
        const room = code ? registry.get(code) : undefined
        if (!room) return fail('no-room')
        if (room.host.token !== msg.token) return fail('not-host')
        bind(room, room.host)
        return { ok: true, room: room.code, you: room.host.id }
      }
      const code = normalizeRoomCode(msg.room)
      const room = code ? registry.get(code) : undefined
      if (!room) return fail('no-room')
      const joined = room.join(msg.token, config.maxRoomPlayers)
      if (!joined.ok) return joined
      bind(room, joined.player)
      return { ok: true, room: room.code, you: joined.player.id }
    })

    const asHost = (action: (room: Room) => unknown) => (): unknown => {
      if (!session) return fail('not-joined')
      if (session.player.role !== 'host') return fail('not-host')
      return action(session.room)
    }
    on(
      C2S.start,
      asHost((room) => room.start()),
    )
    on(
      C2S.advance,
      asHost((room) => room.advance()),
    )
    on(
      C2S.playAgain,
      asHost((room) => room.playAgain()),
    )

    on(C2S.cut, (payload) => {
      if (!session) return fail('not-joined')
      const msg = payload as Partial<CutMessage> | undefined
      if (!msg || !Number.isInteger(msg.played) || !Number.isInteger(msg.position)) return fail('bad-request')
      return session.room.cut(session.player.id, msg.played as number, msg.position as number)
    })

    socket.on('disconnect', () => {
      if (!session) return
      const { room, player } = session
      const k = key(room, player)
      if (live.get(k)?.id !== socket.id) return
      live.delete(k)
      room.setConnected(player, false)
    })
  })
}
