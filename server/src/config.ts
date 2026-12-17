/**
 * Server settings, from the environment with defaults. Limits are explained in decisions.md and
 * the README.
 */
import { type AppEnv, parseAppEnv } from './app-env.ts'
import { GRACE_MS, ROOM_IDLE_MS } from '@duncederby/shared/protocol.ts'
import { isTimeZone } from '@duncederby/shared/solo.ts'

export interface ServerConfig {
  /** APP_ENV: dev has the developer tools, play does not (app-env.ts). */
  appEnv: AppEnv
  port: number
  host: string
  /** Folder for events.jsonl; null keeps the log in memory only (tests). */
  logDir: string | null
  /** Built client (client/dist); null serves no pages (tests). */
  clientDir: string | null
  /** Overrides the length of every round (ROUND_MS); null keeps each game's own. */
  roundMs: number | null
  /** Solo steps open on calendar dates in this IANA time zone (TIME_ZONE). */
  timeZone: string
  /** ALLOW_TEST_CLOCK=1: the admin may move the solo clock (verification only, dev only; off by default). */
  allowTestClock: boolean
  /** The folder the games are read from. */
  gamesDir: string | null
  graceMs: number
  /** The hosting key (ORGANIZER_TOKEN): creating a Stream room, and unlocking hosting on a phone; null turns both off. */
  organizerToken: string | null
  /** The statistics, the log and their pages need this (ADMIN_TOKEN); null denies them to everyone. */
  adminToken: string | null
  /** The https origin every shown address is built from (PUBLIC_URL); null uses the page's own. */
  publicUrl: string | null
  maxRooms: number
  /** Players in one room, the Host included. */
  maxRoomPlayers: number
  /** Stage pages connected to one room at once. */
  maxStagesPerRoom: number
  /** Control pages connected to one room at once. */
  maxControlsPerRoom: number
  /** Controller sessions one room keeps (the oldest is dropped). */
  maxControlSessions: number
  /** A room with no activity for this long is removed. */
  idleRoomMs: number
  /** Messages per second one connection may send on average, and the burst it may save up. */
  messagesPerSecond: number
  messageBurst: number
  /** Messages dropped for rate before the connection is closed. */
  maxDrops: number
  /** Largest message in bytes. */
  maxMessageBytes: number
  /** Wrong organizer or admin tokens the server takes per minute, all clients together. */
  authFailuresPerMinute: number
}

export const DEFAULTS: ServerConfig = {
  appEnv: 'play',
  port: 8090,
  host: '0.0.0.0',
  logDir: 'data',
  clientDir: null,
  roundMs: null,
  gamesDir: null,
  timeZone: 'Europe/Stockholm',
  allowTestClock: false,
  graceMs: GRACE_MS,
  organizerToken: null,
  adminToken: null,
  publicUrl: null,
  maxRooms: 100,
  maxRoomPlayers: 5001,
  maxStagesPerRoom: 4,
  maxControlsPerRoom: 4,
  maxControlSessions: 16,
  idleRoomMs: ROOM_IDLE_MS,
  messagesPerSecond: 10,
  messageBurst: 20,
  maxDrops: 100,
  maxMessageBytes: 4096,
  authFailuresPerMinute: 10,
}

/** The shortest organizer or admin token the server accepts. */
export const MIN_TOKEN_LENGTH = 16

const int = (name: string, value: string | undefined, fallback: number, min: number): number => {
  if (value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} must be a whole number >= ${min}.`)
  return n
}

/** An https origin such as https://play.example.com (no path, query or fragment), or null when unset. */
export function parsePublicUrl(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  const hint = 'PUBLIC_URL must be an https origin such as https://play.example.com, with no path, query or fragment.'
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error(hint)
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error(hint)
  }
  return url.origin
}

/** TIME_ZONE: an IANA time zone such as Europe/Stockholm; unset keeps the default. */
function timeZone(value: string | undefined): string {
  if (value === undefined || value.trim() === '') return DEFAULTS.timeZone
  if (!isTimeZone(value.trim())) throw new Error('TIME_ZONE must be an IANA time zone such as Europe/Stockholm.')
  return value.trim()
}

function token(name: string, value: string | undefined): string | null {
  if (value === undefined || value === '') return null
  if (value.length < MIN_TOKEN_LENGTH) throw new Error(`${name} must be at least ${MIN_TOKEN_LENGTH} characters long.`)
  return value
}

export function configFromEnv(env: NodeJS.ProcessEnv, clientDir: string | null): ServerConfig {
  return {
    ...DEFAULTS,
    appEnv: parseAppEnv(env.APP_ENV),
    port: int('PORT', env.PORT, DEFAULTS.port, 0),
    host: env.HOST || DEFAULTS.host,
    logDir: env.LOG_DIR || DEFAULTS.logDir,
    clientDir,
    roundMs: env.ROUND_MS ? int('ROUND_MS', env.ROUND_MS, 15_000, 1000) : null,
    gamesDir: env.GAMES_DIR || null,
    timeZone: timeZone(env.TIME_ZONE),
    allowTestClock: env.ALLOW_TEST_CLOCK === '1',
    maxRooms: int('MAX_ROOMS', env.MAX_ROOMS, DEFAULTS.maxRooms, 1),
    maxRoomPlayers: int('MAX_ROOM_PLAYERS', env.MAX_ROOM_PLAYERS, DEFAULTS.maxRoomPlayers, 2),
    organizerToken: token('ORGANIZER_TOKEN', env.ORGANIZER_TOKEN),
    adminToken: token('ADMIN_TOKEN', env.ADMIN_TOKEN),
    publicUrl: parsePublicUrl(env.PUBLIC_URL),
  }
}
