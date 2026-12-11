/**
 * Messages between the server and the two kinds of client (the host screen and the phone).
 *
 * The server is authoritative: a client sends a cut position (a column boundary of the round's
 * cake) and the server counts the pixels. Snapshots are personal: each client gets the state it
 * may see, and nothing about a round's scores is sent before the Host reveals it.
 */
import type { FinalReason, FinalWinner } from './rules/final.ts'

/** Length of a round as shown on every clock. */
export const ROUND_MS = 15_000
/** Network allowance after the shown deadline: cuts that arrive within it still count. */
export const GRACE_MS = 500
/** A second press of the space bar sooner than this after a phase change is ignored. */
export const ADVANCE_COOLDOWN_MS = 800
/** A viewer disconnected for longer than this is not counted when a game starts. */
export const ABSENT_DROP_MS = 120_000

export type Phase = 'lobby' | 'round-open' | 'round-closed' | 'revealed' | 'final-open' | 'final-closed' | 'finished'
export type Role = 'host' | 'viewer'

/**
 * What a player is in this room right now.
 * - host: the Host
 * - waiting: a viewer in the lobby, plays when the game starts
 * - playing: a viewer still in the game
 * - challenger: the viewer who meets the Host in the final
 * - out: eliminated in a qualifying round, spectating
 * - late: joined while a game was running, spectating, plays from the next game
 */
export type PlayerStatus = 'host' | 'waiting' | 'playing' | 'challenger' | 'out' | 'late'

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

/* ---------- Client to server ---------- */

export interface HelloMessage {
  /** Per-device token from browser storage; never shown to anyone else, never logged. */
  token: string
  role: Role
  /** Room code. A host without a code creates a room. */
  room?: string
}

export type Reply<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode }

export type HelloReply = Reply<{ room: string; you: string }>

export interface CutMessage {
  /** Which round (RoundView.played) the cut is for. */
  played: number
  /** Column boundary of the cake, 0 to cake width. */
  position: number
}

export type CutReply = Reply<{ played: number; position: number }>

/** Event names. */
export const C2S = {
  hello: 'hello',
  start: 'start',
  cut: 'cut',
  advance: 'advance',
  playAgain: 'play-again',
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

export interface RoundView {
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
  /** Time left on the clock when this snapshot was made (0 once closed). */
  endsInMs: number
  open: boolean
  cutCount: number
  /** Players in the round, the Host included. */
  playerCount: number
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

export interface RevealView {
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
  plan: number[]
  /** Viewers still in. */
  remaining: number
  hostSaves: number
  round: RoundView | null
  reveal: RevealView | null
  final: FinalView | null
  rematch: boolean
}

export interface Snapshot {
  room: string
  phase: Phase
  you: { id: string; role: Role; status: PlayerStatus; lastResult: LastResult | null }
  /** Viewers who would play if the game started now (lobby), or who are connected (later). */
  viewersJoined: number
  /** Viewers watching who joined during this game (they play next game). */
  lateViewers: number
  game: GameView | null
}

export interface Progress {
  played: number
  cutCount: number
  playerCount: number
  viewersJoined: number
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

/** Device tokens: 32 lowercase hex characters. */
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}
