/**
 * Messages between the server and the three kinds of client in a room:
 * - the viewer's phone (`/<CODE>`), a player;
 * - the stage (`/stage/<CODE>`), the 320 x 180 view loaded as a browser source in streaming
 *   software: it takes no input and is never a player;
 * - the Host's private control (`/control/<CODE>`), authorized by a controller session.
 *
 * The server is authoritative: a client sends a cut position (a column boundary of the round's
 * cake) and the server counts the pixels. Snapshots are personal: each client gets the state it
 * may see. Nothing about a round's result (scores, splits, the cut distribution, the privilege
 * outcome, who is out) is sent to anyone before the Host reveals it, and the Host's cut position
 * is sent to the Host's control only.
 */
import type { FinalReason, FinalWinner } from './rules/final.ts'

/** Length of a round as shown on every clock. */
export const ROUND_MS = 15_000
/** A confirmation that arrives within this long after the clock's zero still counts. */
export const GRACE_MS = 500
/** A second press sooner than this after a phase change is ignored. */
export const ADVANCE_COOLDOWN_MS = 800
/** Viewers disconnected for less than this when a game starts are enrolled in it. */
export const ABSENT_DROP_MS = 120_000
/** A room with no activity for this long expires. */
export const ROOM_IDLE_MS = 6 * 60 * 60_000
/** Socket.io: the path, how often the server pings, and how long it waits for the answer. */
export const SOCKET_PATH = '/socket.io/'
export const PING_INTERVAL_MS = 10_000
export const PING_TIMEOUT_MS = 10_000

export type Phase = 'lobby' | 'round-open' | 'round-closed' | 'revealed' | 'final-open' | 'final-closed' | 'finished'
/** Rehearsal rooms are logged but left out of the statistics by default; only they admit bots. */
export type RoomMode = 'rehearsal' | 'measured'
export type ClientRole = 'viewer' | 'stage' | 'control'

/**
 * What a viewer is in this room right now (as of the last reveal).
 * - waiting: in the lobby, plays when the game starts
 * - playing: still in the game
 * - challenger: the viewer who meets the Host in the final
 * - out: eliminated in a qualifying round, spectating
 * - late: joined while a game was running, spectating, plays from the next game
 */
export type PlayerStatus = 'waiting' | 'playing' | 'challenger' | 'out' | 'late'

export type ErrorCode =
  | 'bad-request'
  | 'no-room'
  | 'room-full'
  | 'too-many-rooms'
  | 'not-host'
  | 'host-device'
  | 'not-joined'
  | 'no-viewers'
  | 'wrong-phase'
  | 'wrong-round'
  | 'not-playing'
  | 'too-late'
  | 'too-soon'
  | 'invalid-cut'
  | 'rate-limited'
  | 'replaced'
  | 'revoked'
  | 'measured-room'
  | 'too-many-stages'
  | 'too-many-controls'

/* ---------- Client to server ---------- */

export interface ViewerHello {
  role: 'viewer'
  /** Per-device token from browser storage; never shown to anyone else, never logged. */
  token: string
  room: string
  /** A test bot (npm run rehearse). Only Rehearsal rooms admit bots. */
  bot?: boolean
}

export interface StageHello {
  role: 'stage'
  room: string
}

export interface ControlHello {
  role: 'control'
  room: string
  /** The device token; a device with the controls open cannot also join as a viewer. */
  token: string
  /** A controller session from an earlier exchange (kept in browser storage). */
  session?: string
  /** The room's control secret from the link's fragment, exchanged for a session. */
  secret?: string
}

export type HelloMessage = ViewerHello | StageHello | ControlHello

export type Reply<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode }

export type HelloReply = Reply<{
  room: string
  /** Your player id (viewers), the Host's id (control), null (stage). */
  you: string | null
  mode: RoomMode
  /** The public origin addresses are built from (PUBLIC_URL), or null to use the page's own. */
  publicUrl: string | null
  /** Control only: the controller session to keep. */
  session?: string
}>

export interface CutMessage {
  /** Which round (played) the cut is for. */
  played: number
  /** Column boundary of the cake, 0 to cake width. */
  position: number
}

export type CutReply = Reply<{ played: number; position: number }>

/** Reveal or open the next round: names the round it means, so a repeated press does nothing. */
export interface RoundRef {
  game: string
  played: number
}

/** Play again after this game: a repeated press does nothing. */
export interface GameRef {
  game: string
}

export type RevokeReply = Reply<{ secret: string }>

/** Event names. */
export const C2S = {
  hello: 'hello',
  start: 'start',
  cut: 'cut',
  reveal: 'reveal',
  next: 'next',
  playAgain: 'play-again',
  revoke: 'revoke',
} as const

export const S2C = {
  state: 'state',
  progress: 'progress',
  kicked: 'kicked',
} as const

/* ---------- Server to client ---------- */

export interface CutView {
  position: number
  left: number
  right: number
}

/** A round as everyone may see it: no scores, no positions. */
export interface PublicRound {
  /** Rounds played before this one in the game, replays included: the id a cut refers to. */
  played: number
  kind: 'qualifying' | 'final'
  /** Qualifying round number (1-based); for the final, the number of qualifying rounds planned. */
  number: number
  /** This round replays one that nobody cut. */
  replay: boolean
  /** The last planned qualifying round: its winner meets the Host. */
  lastPlanned: boolean
  places: number
  cakeSeed: number
  durationMs: number
  /** Time left on the clock when this message was made (0 once closed). */
  endsInMs: number
  open: boolean
  /** Confirmed cuts so far, the Host's included. */
  cutCount: number
  /** Players in the round, the Host included. */
  playerCount: number
  /** Whether the Host has a confirmed cut: a state only, never where. */
  hostCut: boolean
}

/** The viewer's own view of the round. */
export interface RoundView extends PublicRound {
  /** Whether you cut in this round. */
  youPlay: boolean
  /** Your confirmed cut (the server has it; it is final). Scores come with the reveal. */
  yourCut: { position: number } | null
}

export interface TieView {
  tied: number
  spots: number
  method: 'earlier-rounds' | 'random-draw'
  /** For a draw: how many were drawn from, and for how many places. */
  drawFrom: number | null
  drawSpots: number | null
}

export interface PublicReveal {
  played: number
  number: number
  cakeSeed: number
  /** Nobody cut: nobody advances, the round is replayed on a new cake. */
  replay: boolean
  places: number
  /** Viewers in the round. */
  players: number
  cutCount: number
  missedCount: number
  advancing: number
  eliminated: number
  host: CutView | null
  hostSaved: boolean
  /** Saves so far in this game, this one included. */
  hostSaves: number
  lastAdvancing: CutView | null
  best: CutView | null
  /**
   * Every viewer's cut line, with the advancing ones marked: for the round that decides the
   * Challenger and for any round with 8 or fewer viewers cutting. Null otherwise.
   */
  lines: Array<{ position: number; advanced: boolean }> | null
  /** How many viewer cuts landed on each column boundary (index = position). */
  spread: number[]
  tie: TieView | null
  next: 'qualifying' | 'final'
  /** Viewers still in after this round. */
  remaining: number
}

export interface RevealView extends PublicReveal {
  /** Your own result, if you cut in this round. */
  you: { cut: CutView | null; rank: number | null; advanced: boolean; drawn: 'won' | 'lost' | null } | null
}

export interface FinalView {
  played: number
  cakeSeed: number
  host: CutView | null
  challenger: CutView | null
  winner: FinalWinner
  reason: FinalReason
  capOn: 'host' | 'challenger' | null
  hostSaves: number
}

export interface LastResult {
  /** Which round it was. */
  kind: 'qualifying' | 'final'
  number: number
  cut: CutView | null
  advanced: boolean
}

export interface GameView {
  id: string
  /** Viewers who play in this game. */
  n: number
  /** Of them, test bots. */
  bots: number
  plan: number[]
  /** Viewers still in (as of the last reveal). */
  remaining: number
  /** Privilege saves so far (as of the last reveal). */
  hostSaves: number
  round: RoundView | null
  reveal: RevealView | null
  final: FinalView | null
  rematch: boolean
}

/** A viewer's snapshot. */
export interface Snapshot {
  room: string
  phase: Phase
  you: { id: string; status: PlayerStatus; lastResult: LastResult | null }
  /** Viewers who would play if the game started now (lobby), or who are connected (later). */
  viewersJoined: number
  /** Of them, test bots. */
  botsJoined: number
  /** Viewers watching who joined during this game (they play next game). */
  lateViewers: number
  game: GameView | null
}

export interface PublicGame {
  id: string
  n: number
  bots: number
  plan: number[]
  remaining: number
  hostSaves: number
  rematch: boolean
  round: PublicRound | null
  reveal: PublicReveal | null
  final: FinalView | null
  /** How long ago the current reveal was shown, when this message was made; null before it. */
  revealAgeMs: number | null
}

/** The stage's snapshot: what may be on stream. */
export interface StageSnapshot {
  room: string
  mode: RoomMode
  phase: Phase
  viewersJoined: number
  botsJoined: number
  lateViewers: number
  game: PublicGame | null
}

/** The Host control's snapshot: the stage's, plus the Host's own cut. */
export interface ControlSnapshot extends StageSnapshot {
  /** The Host's confirmed cut in the current round. */
  yourCut: { played: number; position: number } | null
  /** Control pages connected right now. */
  controllers: number
}

export interface Progress {
  played: number
  cutCount: number
  playerCount: number
  hostCut: boolean
  viewersJoined: number
  botsJoined: number
}

export interface Kicked {
  error: ErrorCode
}

/** The heading of a qualifying round, e.g. "Round 2". */
export function roundTitle(round: { kind: 'qualifying' | 'final'; number: number }): string {
  return round.kind === 'final' ? 'Final' : `Round ${round.number}`
}

/** "6 tied for 2 spots · random draw" or "3 tied for 1 spot · earlier rounds". */
export function tieLine(tie: TieView): string {
  const spots = (n: number): string => `${n} ${n === 1 ? 'spot' : 'spots'}`
  if (tie.method === 'random-draw' && tie.drawFrom !== null && tie.drawSpots !== null) return `${tie.drawFrom} tied for ${spots(tie.drawSpots)} · random draw`
  return `${tie.tied} tied for ${spots(tie.spots)} · earlier rounds`
}

/** "8 viewers · 7 test bots", or "8 viewers" without bots. */
export function viewersLine(viewers: number, bots: number): string {
  const v = `${viewers} ${viewers === 1 ? 'viewer' : 'viewers'}`
  return bots > 0 ? `${v} · ${bots} test ${bots === 1 ? 'bot' : 'bots'}` : v
}

/** Device tokens: 32 lowercase hex characters. */
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

/** Control secrets and controller sessions: 43 base64url characters (32 random bytes). */
export function isSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

/** Paths of a room's three pages. */
export const paths = {
  player: (room: string): string => `/${room}`,
  stage: (room: string): string => `/stage/${room}`,
  control: (room: string): string => `/control/${room}`,
}
