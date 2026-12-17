/**
 * Messages between the server and the kinds of client in a room:
 * - the participant's phone (`/<CODE>`), a player;
 * - the stage (`/stage/<CODE>`), the 320 x 180 view loaded as a browser source in streaming
 *   software or on a TV: it takes no input and is never a player;
 * - the private control (`/control/<CODE>`), authorized by a controller session. In a Stream room
 *   its holder is the Host, who plays every round;
 * - the host's phone of a party opened from a TV (`/<CODE>` too), authorized by its hosting grant: it
 *   controls the party and plays in it when the host does.
 *
 * And one that is in no room yet: a TV waiting to be set up (`/tv`), which becomes a stage.
 *
 * The server is authoritative: a client sends its game's input (a submission, for example a cut
 * position) and the server's game part scores it. Snapshots are personal: each client gets the
 * state it may see. Nothing about a round's result (outcomes, the game's picture of the round, the
 * privilege outcome, who is out) is sent to anyone before the round is revealed, and a
 * participant's locked submission goes to that participant only until the reveal.
 *
 * The game's parts of a message (`task`, `yours`, entry views, `show`) are opaque here: each game
 * types them in its own `view.ts`.
 */
import type { FormatId } from './game/contract.ts'
import type { FinalReason, FinalWinner } from './rules/final.ts'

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
/** A waiting TV's six-digit code is good for this long. */
export const DISPLAY_CODE_MS = 120_000
/** Seats of a party opened from a TV, the playing host included. */
export const PARTY_SEATS = { min: 3, max: 8 } as const

export type Phase = 'lobby' | 'round-open' | 'round-closed' | 'revealed' | 'final-open' | 'final-closed' | 'finished'
/** Rehearsal rooms are logged but left out of the statistics by default; only they admit bots. */
export type RoomMode = 'rehearsal' | 'measured'
/** Stream: the Elimination format, the Host protected, generated labels. Party: the Points format, names, the stage on a TV. */
export type RoomPreset = 'stream' | 'party'
export type ClientRole = 'viewer' | 'stage' | 'control' | 'host' | 'display'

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
  | 'invalid-entry'
  | 'rate-limited'
  | 'replaced'
  | 'revoked'
  | 'measured-room'
  | 'too-many-stages'
  | 'too-many-controls'
  | 'no-game'
  | 'already-locked'
  | 'roster-too-small'
  | 'bad-name'
  | 'no-action'
  | 'game-hidden'
  /** This server does not offer it (a developer tool on play). */
  | 'not-offered'
  /** A party needs more seated players before it starts. */
  | 'too-few-players'
  /** The host ended the party. */
  | 'ended'
  /** This browser hosts the party: say hello as its host. */
  | 'host-phone'
  /** The hosting grant is missing, revoked or expired. */
  | 'not-trusted'
  /** Too many screens are waiting right now. */
  | 'busy'
  /** A waiting TV's code: wrong, over, its TV gone, or used by someone else. */
  | 'unknown-code'
  | 'expired'
  | 'screen-gone'
  | 'already-connected'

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

/** The host's phone: its hosting grant travels in a cookie, `csrf` is the token that goes with it. */
export interface HostHello {
  role: 'host'
  room: string
  csrf: string
}

/** A TV waiting to be set up; `display` is its credential from an earlier hello of the same page. */
export interface DisplayHello {
  role: 'display'
  display?: string
}

export type HelloMessage = ViewerHello | StageHello | ControlHello | HostHello | DisplayHello

/** What a waiting TV shows. `paired`: it is now the stage of that room. */
export type DisplayState = { status: 'waiting'; code: string; expiresInMs: number } | { status: 'expired' } | { status: 'paired'; room: string }

/** The answer to a waiting TV's hello: it is in no room, so nothing about one. */
export interface DisplayWelcome {
  ok: true
  /** The page keeps it in memory and sends it after a lost connection. */
  display: string
  state: DisplayState
  publicUrl: string | null
  /** Ids of the games of the pack a party plays, so the TV can fetch their pictures meanwhile. */
  games: string[]
}

export type Reply<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode; message?: string }

export type HelloReply = Reply<{
  room: string
  /** Your player id (viewers), the Host's id (control), null (stage). */
  you: string | null
  mode: RoomMode
  /** The public origin addresses are built from (PUBLIC_URL), or null to use the page's own. */
  publicUrl: string | null
  preset: RoomPreset
  format: FormatId
  /** The room asks for names (Party by default). */
  names: boolean
  /** Viewers: the room asks for names and this player has none yet. */
  needsName?: boolean
  /** Control only: the controller session to keep. */
  session?: string
}>

/** A participant's final submission for one round. */
export interface SubmitMessage {
  /** Which round (played) it is for. */
  played: number
  /** The game's input, for example `{ position }`. */
  submission: unknown
}

/** One action of a participant before the final submission (for example: ask about a card, call it). */
export interface ActMessage {
  played: number
  action: unknown
}

/** The game's private answer to an action, for the sender only. */
export type ActReply = Reply<{ played: number; reply: unknown }>

/** The stored submission's locked view: a repeated submit returns the first one (submissions are final). */
export type SubmitReply = Reply<{ played: number; locked: unknown }>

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
  submit: 'submit',
  act: 'act',
  reveal: 'reveal',
  next: 'next',
  playAgain: 'play-again',
  name: 'name',
  playToo: 'play-too',
  revoke: 'revoke',
  /** Rehearsal rooms: server-run test bots join ({ count }). */
  addBots: 'add-bots',
  /** Try rooms: the session starts over from the same seed ({ game }). */
  tryAgain: 'try-again',
  /** The host's phone: the party is over for everyone. */
  endParty: 'end-party',
  /** A waiting TV: a new code after the old one expired; stop waiting. */
  newCode: 'new-code',
  cancelDisplay: 'cancel-display',
} as const

export const S2C = {
  state: 'state',
  progress: 'progress',
  kicked: 'kicked',
  /** A waiting TV's state changed (DisplayState). */
  display: 'display',
} as const

/* ---------- Server to client ---------- */

/** A round as everyone may see it: no outcomes, no submissions. */
export interface PublicRound {
  /** Rounds played before this one in the session, replays included: the id a submission refers to. */
  played: number
  kind: 'qualifying' | 'final'
  /** Qualifying round number (1-based); for the final, the number of qualifying rounds planned. */
  number: number
  /** This round replays one without enough entries. */
  replay: boolean
  /** The last planned qualifying round: its winner meets the Host. */
  lastPlanned: boolean
  places: number
  /** The mini-game's id. */
  game: string
  /** The task's seed. */
  seed: number
  /** The game's public view of the task. */
  task: unknown
  durationMs: number
  /** Time left on the clock when this message was made (0 once closed). */
  endsInMs: number
  open: boolean
  /** Locked submissions so far, the Host's included. */
  lockedCount: number
  /** Players in the round, the Host included. */
  playerCount: number
  /** Whether the Host has locked a submission: a state only, never what. */
  hostLocked: boolean
  /** Moments of the round at which the game changes everyone's state, in ms after the opening. */
  checkpointsMs: number[]
  /** Each participant's public progress word, for games that have one; null otherwise. */
  progress: RoundProgress | null
}

/** Who is where in a round, by the game's public progress words ("investigating", "called", "locked"). */
export interface RoundProgress {
  /** How many participants show each word. */
  counts: Record<string, number>
  /** The first participants by join order, with their labels (the Host first). */
  players: Array<{ label: string; word: string }>
  /** Participants not in `players`. */
  more: number
}

/** The viewer's own view of the round. */
export interface RoundView extends PublicRound {
  /** Whether you play in this round. */
  youPlay: boolean
  /** Your locked submission's view (the server has it; it is final). Its outcome comes with the reveal. */
  yours: unknown | null
  /** Your own private state in the game (its `privateView`): your answers, never anyone else's. */
  mine: unknown | null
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
  game: string
  seed: number
  task: unknown
  /** Fewer valid entries than the game needs: nobody advances, the round is replayed on a new task. */
  replay: boolean
  places: number
  /** Viewers in the round. */
  players: number
  /** Viewers with a valid entry. */
  entries: number
  /** Viewers with no entry. */
  missedCount: number
  advancing: number
  eliminated: number
  /** The Host's entry view, or null for no entry. */
  host: unknown | null
  hostSaved: boolean
  /** Saves so far in this game, this one included. */
  hostSaves: number
  lastAdvancing: unknown | null
  best: unknown | null
  /**
   * Every viewer's entry view, with the advancing ones marked: for the round that decides the
   * Challenger and for any round with 8 or fewer viewer entries. Null otherwise.
   */
  lines: Array<{ entry: unknown; advanced: boolean }> | null
  /** The game's picture of the round. */
  show: unknown
  tie: TieView | null
  next: 'qualifying' | 'final'
  /** Viewers still in after this round. */
  remaining: number
}

export interface RevealView extends PublicReveal {
  /** Your own result, if you played in this round. */
  you: { entry: unknown | null; rank: number | null; advanced: boolean; drawn: 'won' | 'lost' | null } | null
}

export interface FinalView {
  played: number
  game: string
  seed: number
  task: unknown
  host: unknown | null
  challenger: unknown | null
  /** The game's picture of the final. */
  show: unknown
  winner: FinalWinner
  reason: FinalReason
  capOn: 'host' | 'challenger' | null
  hostSaves: number
}

/** One taken seat of a party. Its place in the list never changes while it is taken. */
export interface PartySeat {
  label: string
  /** The host, who plays too. */
  host: boolean
}

/** A party opened from a TV, as the TV shows it in the lobby. */
export interface PartyLobby {
  /** "Quick Derby" */
  pack: string
  rounds: number
  min: number
  max: number
  seated: number
  /** Players still needed before it can start. */
  missing: number
  /** The host's name, or null when the host does not play. */
  host: string | null
  /** One entry per seat; null is a free one. */
  seats: Array<PartySeat | null>
}

/** The lobby on the host's phone, and what its owner may do. */
export interface PartyHosting extends PartyLobby {
  playing: boolean
  /** Dev only: seats that test bots may take; null elsewhere. */
  testBots: number | null
}

/** The same for one phone: what concerns its owner. */
export interface PartyPhone {
  pack: string
  rounds: number
  host: string | null
  /** This person has a seat. */
  seated: boolean
  /** No seat is free. */
  full: boolean
  /** The host's phone only. */
  hosting: PartyHosting | null
}

export interface LastResult {
  /** Which round it was. */
  kind: 'qualifying' | 'final'
  number: number
  game: string
  entry: unknown | null
  advanced: boolean
}

/** One participant's line in a Points reveal: place, entry and points of the round. */
export interface PointsRow {
  label: string
  /** The game's entry view, or null for "No entry". */
  entry: unknown | null
  /** 1-based place among the valid entries (ties share it), or null for "No entry". */
  place: number | null
  /** "4", "1.5", "0". */
  points: string
}

export interface StandingRow {
  label: string
  /** "7.5" */
  total: string
  place: number
}

/** The Points format's view of a session (the Party preset). */
export interface PointsView {
  /** Rounds in the playlist. */
  rounds: number
  /** The round being revealed (phase `revealed`), or null. */
  reveal: {
    number: number
    game: string
    seed: number
    task: unknown
    show: unknown
    /** Whether the round gave points (enough valid entries). */
    counted: boolean
    entries: number
    minEntries: number
    rows: PointsRow[]
    /** The last round: the next step is the final standings. */
    last: boolean
  } | null
  /** Totals after the rounds revealed so far, best first. */
  standings: StandingRow[]
  /** The end (phase `finished`): the winner first, then the cap. */
  end: { winners: string[]; cap: string | null; sharedLast: boolean; allEqual: boolean } | null
}

/** A participant's own line in the Points view. */
export interface PointsYou {
  /** This round (at a reveal), or null. */
  round: { entry: unknown | null; place: number | null; points: string } | null
  total: string
  place: number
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
  format: FormatId
  /** The Points format's view (Party), or null in Elimination. */
  points: (PointsView & { you: PointsYou | null }) | null
}

/** A viewer's snapshot. */
export interface Snapshot {
  room: string
  phase: Phase
  you: { id: string; label: string; status: PlayerStatus; lastResult: LastResult | null }
  /** Viewers who would play if the game started now (lobby), or who are connected (later). */
  viewersJoined: number
  /** Of them, test bots. */
  botsJoined: number
  /** Viewers watching who joined during this game (they play next game). */
  lateViewers: number
  /** The game the room plays next (in the lobby) or now. */
  next: string
  preset: RoomPreset
  format: FormatId
  playlist: string[]
  game: GameView | null
  /** A party opened from a TV; null in every other room. */
  party: PartyPhone | null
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
  format: FormatId
  points: PointsView | null
  /** How long ago the current reveal was shown, when this message was made; null before it. */
  revealAgeMs: number | null
}

/** The stage's snapshot: what may be on stream. */
export interface StageSnapshot {
  room: string
  mode: RoomMode
  preset: RoomPreset
  format: FormatId
  /** The room's playlist: game ids in order. */
  playlist: string[]
  phase: Phase
  viewersJoined: number
  botsJoined: number
  lateViewers: number
  /** The game the room plays next (in the lobby) or now. */
  next: string
  /** With names on: who has joined (labels, in join order, the playing organizer first). Null with names off. */
  names: string[] | null
  game: PublicGame | null
  /** A party opened from a TV; null in every other room. */
  party: PartyLobby | null
}

/** The Host control's snapshot: the stage's, plus the Host's own submission. */
export interface ControlSnapshot extends StageSnapshot {
  /** The Host's locked submission in the current round. */
  yours: { played: number; locked: unknown } | null
  /** The Host's own private state in the game (its `privateView`). */
  mine: unknown | null
  /** The Host plays (always in Stream; in Party when the organizer plays too). */
  hostPlays: boolean
  /** Control pages connected right now. */
  controllers: number
  /** A Try room (the admin's Try page): "Play this round again" is offered. */
  trial: boolean
}

export interface Progress {
  played: number
  lockedCount: number
  playerCount: number
  hostLocked: boolean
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

/** A waiting TV's code: six digits. */
export function isDisplayCode(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value)
}

/** "742 619": a code as it is shown. */
export function displayCodeText(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`
}

/** Paths of a room's three pages. */
export const paths = {
  player: (room: string): string => `/${room}`,
  stage: (room: string): string => `/stage/${room}`,
  control: (room: string): string => `/control/${room}`,
  /** A waiting TV, and the phone page that sets it up. */
  tv: '/tv',
  pair: (code?: string): string => (code ? `/pair/${code}` : '/pair'),
}
