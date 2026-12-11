/** Helpers for the server tests: a fake clock and scheduler, tokens, positions with known deviations. */
import { bestCut, generateCake } from '@duncederby/shared/half-baked/cake.ts'
import { GRACE_MS, ROUND_MS, type RoomMode } from '@duncederby/shared/protocol.ts'
import { newSecret } from './control-auth.ts'
import { MemoryEventLog } from './event-log.ts'
import { Room, type RoomDeps } from './room.ts'

export interface Harness {
  deps: RoomDeps
  log: MemoryEventLog
  /** Moves the clock forward and runs every timer that is due. */
  tick(ms: number): void
  now(): number
}

export function harness(overrides: Partial<RoomDeps> = {}): Harness {
  let now = 1_700_000_000_000
  let seq = 12345
  const timers: Array<{ at: number; fn: () => void; cancelled: boolean }> = []
  const log = new MemoryEventLog(() => now)
  const deps: RoomDeps = {
    now: () => now,
    schedule(fn, ms) {
      const t = { at: now + ms, fn, cancelled: false }
      timers.push(t)
      return () => {
        t.cancelled = true
      }
    },
    random32: () => {
      seq = (Math.imul(seq, 1103515245) + 12345) >>> 0
      return seq
    },
    log: (e) => log.write(e),
    roundMs: ROUND_MS,
    graceMs: GRACE_MS,
    ...overrides,
  }
  return {
    deps,
    log,
    now: () => now,
    tick(ms) {
      now += ms
      for (const t of [...timers].sort((a, b) => a.at - b.at)) {
        if (!t.cancelled && t.at <= now) {
          t.cancelled = true
          t.fn()
        }
      }
    },
  }
}

export const token = (i: number): string => i.toString(16).padStart(32, '0')

/** A room on the harness (Measured unless told otherwise), with a fresh control secret. */
export function newRoom(h: Harness, mode: RoomMode = 'measured', code = 'BCDF'): Room {
  return new Room(code, h.deps, { mode, controlSecret: newSecret() })
}

/** A room with a connected host and `n` connected viewers in the lobby. */
export function roomWithViewers(h: Harness, n: number, mode: RoomMode = 'measured'): { room: Room; viewers: string[] } {
  const room = newRoom(h, mode)
  room.setConnected(room.host, true)
  const viewers: string[] = []
  for (let i = 1; i <= n; i++) {
    const r = room.join(token(i), 10_000)
    if (!r.ok) throw new Error(r.error)
    room.setConnected(r.player, true)
    viewers.push(r.player.id)
  }
  return { room, viewers }
}

/**
 * Cut positions for the open round of a room, ordered by deviation: positions(k) is k columns away
 * from the best cut, so a larger k is a strictly worse cut (every column of a cake has pixels).
 */
export function positionsFor(cakeSeed: number): { best: number; width: number; away(k: number): number } {
  const cake = generateCake(cakeSeed)
  const best = bestCut(cake).cut
  return {
    best,
    width: cake.width,
    away(k: number) {
      const right = best + k
      return right <= cake.width ? right : best - k
    },
  }
}
