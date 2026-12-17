/**
 * Helpers for the server tests: a fake clock and scheduler, tokens, the fixture games, and cuts
 * with known deviations. Test fixtures may name games; the server's runtime code never does.
 */
import { GRACE_MS, type RoomMode } from '@duncederby/shared/protocol.ts'
import { bestCut, generateCake } from '../../games/half-baked/cake.ts'
import { facts as halfBakedFacts } from '../../games/half-baked/game.ts'
import halfBaked from '../../games/half-baked/server.ts'
import { newSecret } from './control-auth.ts'
import { MemoryEventLog } from './event-log.ts'
import { DEFAULT_GAMES_DIR, type GameRegistry, registryOf } from './games.ts'
import { Room, type RoomDeps } from './room.ts'

/** Half Baked's round length: the fixture game's clock. */
export const ROUND_MS = halfBakedFacts.roundMs
export const HALF_BAKED = halfBakedFacts.id

/** The games the server tests play: the real Half Baked from its folder. */
export function fixtureGames(): GameRegistry {
  return registryOf(DEFAULT_GAMES_DIR, new Map([[HALF_BAKED, halfBaked]]))
}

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
    roundMs: null,
    graceMs: GRACE_MS,
    games: fixtureGames(),
    // Most room tests use bots and Rehearsal rooms; what play refuses is tested on its own.
    devTools: true,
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

/** A room on the harness (Measured unless told otherwise), playing Half Baked, with a fresh control secret. */
export function newRoom(h: Harness, mode: RoomMode = 'measured', code = 'BCDF', game = HALF_BAKED): Room {
  return new Room(code, h.deps, { mode, game, controlSecret: newSecret() })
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
 * A Half Baked cut through the room's generic submit, answered in the shape the tests were written
 * for: `{ ok: true, played, position }`, or `{ ok: false, error }`.
 */
export function cut(
  room: Room,
  playerId: string,
  played: number,
  position: number,
): { ok: true; played: number; position: number } | { ok: false; error: string } {
  const r = room.submit(playerId, played, { position })
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, played: r.played, position: (r.locked as { position: number }).position }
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
