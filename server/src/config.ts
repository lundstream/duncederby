/**
 * Server settings, from the environment with defaults. Limits are explained in decisions.md.
 */
import { GRACE_MS, ROUND_MS } from '@duncederby/shared/protocol.ts'

export interface ServerConfig {
  port: number
  host: string
  /** Folder for events.jsonl; null keeps the log in memory only (tests). */
  logDir: string | null
  /** Built client (client/dist); null serves no pages (tests). */
  clientDir: string | null
  roundMs: number
  graceMs: number
  maxRooms: number
  /** Players in one room, the Host included. */
  maxRoomPlayers: number
  /** A room with nobody connected for this long is removed. */
  idleRoomMs: number
  /** Messages per second one connection may send on average, and the burst it may save up. */
  messagesPerSecond: number
  messageBurst: number
  /** Messages dropped for rate before the connection is closed. */
  maxDrops: number
  /** Largest message in bytes. */
  maxMessageBytes: number
  /** Rooms one connection may create (refilled one per minute). */
  roomsPerConnection: number
}

export const DEFAULTS: ServerConfig = {
  port: 8090,
  host: '0.0.0.0',
  logDir: 'data',
  clientDir: null,
  roundMs: ROUND_MS,
  graceMs: GRACE_MS,
  maxRooms: 100,
  maxRoomPlayers: 5001,
  idleRoomMs: 30 * 60_000,
  messagesPerSecond: 10,
  messageBurst: 20,
  maxDrops: 100,
  maxMessageBytes: 4096,
  roomsPerConnection: 3,
}

const int = (value: string | undefined, fallback: number, min: number): number => {
  if (value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < min) throw new Error(`Expected a whole number >= ${min}, got "${value}"`)
  return n
}

export function configFromEnv(env: NodeJS.ProcessEnv, clientDir: string | null): ServerConfig {
  return {
    ...DEFAULTS,
    port: int(env.PORT, DEFAULTS.port, 0),
    host: env.HOST || DEFAULTS.host,
    logDir: env.LOG_DIR || DEFAULTS.logDir,
    clientDir,
    roundMs: int(env.ROUND_MS, DEFAULTS.roundMs, 1000),
    maxRooms: int(env.MAX_ROOMS, DEFAULTS.maxRooms, 1),
    maxRoomPlayers: int(env.MAX_ROOM_PLAYERS, DEFAULTS.maxRoomPlayers, 2),
  }
}
