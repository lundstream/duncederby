/**
 * One room: the Host, the viewers, the phases and the clock. The server is authoritative: it owns
 * the seed, the tasks, the deadlines and every outcome. Clients send their game's submission; the
 * round's game (games/<id>/server.ts, through the registry) checks it, keeps it and resolves the
 * round. This file never names a game.
 *
 * Phases: lobby -> round-open -> round-closed -> revealed -> (next round ...) -> final-open ->
 * final-closed -> finished -> (play again) -> round-open ...
 *
 * Hidden information. When a round closes the rules engine moves the game on at once, but every
 * snapshot is built from the state as of the last reveal (`shown`), so nobody (the Host included)
 * learns an outcome, the game's picture of the round, the privilege outcome or who is out before
 * the Host reveals it. A participant's locked submission goes to that participant only (the Host's
 * to the Host's control); the stage and the viewers learn whether the Host has locked, never what.
 *
 * The room has no sockets and no real timers: time, scheduling, randomness and the event log are
 * injected, and it tells its listener whose snapshots must be sent. The socket layer (io.ts) does
 * the sending.
 */
import { type FormatId, type GameServer, type Outcome, PlayerError } from '@duncederby/shared/game/contract.ts'
import { type PartyEnd, partyEnd, pointsText, type RoundPoints, roundPoints, standings } from '@duncederby/shared/formats/points.ts'
import { cleanName, generatedLabel, labelFor } from '@duncederby/shared/names.ts'
import {
  ABSENT_DROP_MS,
  ADVANCE_COOLDOWN_MS,
  type ControlSnapshot,
  type ErrorCode,
  type FinalView,
  type GameView,
  type LastResult,
  type PartyLobby,
  type PartyPhone,
  type Phase,
  type PlayerStatus,
  type Progress,
  type PublicGame,
  type PublicReveal,
  type PublicRound,
  type RevealView,
  type PointsView,
  type PointsYou,
  type RoomMode,
  type RoomPreset,
  type RoundProgress,
  type RoundView,
  type Snapshot,
  type StageSnapshot,
} from '@duncederby/shared/protocol.ts'
import type { Entry } from '@duncederby/shared/rules/entry.ts'
import {
  advanceGame,
  currentRound,
  taskSeedFor,
  newGame,
  type FinalResult,
  type GameState,
  type QualifyingResult,
  type RoundResult,
  type RoundSpec,
} from '@duncederby/shared/rules/game.ts'
import { ControlAuth } from './control-auth.ts'
import type { LogEvent } from './event-log.ts'
import type { GameRegistry } from './games.ts'
import { type BotRoom, ServerBots } from './room-bots.ts'

/** Test bots added in one press of "Add test bots". */
export const MAX_BOTS_PER_ADD = 50

export interface RoomDeps {
  now(): number
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  schedule(fn: () => void, ms: number): () => void
  /** An unsigned 32-bit random number (seeds and ids). */
  random32(): number
  log(event: LogEvent): void
  /** Overrides the length of every round (ROUND_MS, the simulation, tests); null keeps each game's own. */
  roundMs: number | null
  graceMs: number
  games: GameRegistry
  /** Whether a new session may start this game (the visibility setting); every game when absent. */
  visible?(id: string): boolean
  /**
   * The developer tools exist on this server (APP_ENV dev, app-env.ts). Without them there is no Rehearsal
   * or Try room, no test bot by any way in, and no Party room but one opened from a TV.
   */
  devTools?: boolean
}

export interface RoomListener {
  /** Every snapshot may have changed. */
  all(): void
  /** These viewers' snapshots changed. */
  players(ids: readonly string[]): void
  /** The stage's and the control's snapshots changed (counts, connections). */
  public(): void
  /** A submission arrived: the live counter on the stage and the control. */
  progress(): void
}

export interface Player {
  readonly id: string
  /** The device token (viewers); empty for the Host, who is identified by controller sessions. */
  readonly token: string
  readonly role: 'host' | 'viewer'
  /** A test bot (npm run rehearse). */
  readonly bot: boolean
  connected: boolean
  /** When the player was last connected (now, if connected). */
  lastSeen: number
  lastResult: LastResult | null
  /** The name the player gave (rooms with names), plain text; never logged. */
  name: string | null
  /** What the stage and the others see: "Host", a generated label ("Lurker #4") or the name ("Anna (2)"); never logged. */
  label: string
}

export interface RoomOptions {
  mode: RoomMode
  /** The control link's secret (see control-auth.ts). */
  controlSecret: string
  /** Stream (Elimination, the Host protected, generated labels) or Party (Points, names). Default Stream. */
  preset?: RoomPreset
  /** The games in order (game ids from the registry). */
  playlist?: readonly string[]
  /** Shorthand for a playlist of one game. */
  game?: string
  /** Ask for names (default: on in Party, off in Stream). Never changes the format. */
  names?: boolean
  maxControlSessions?: number
  /**
   * A Try room (the admin's Try page; Rehearsal only): every session starts from this seed and its
   * first round plays this task seed; hidden games may be played; "Play this round again" restarts.
   */
  trial?: { seed: number }
  /**
   * A party opened from a TV (Party preset only): the pack's title, the hosting grant of the one phone that
   * controls it, and its seats. Everyone who plays has a seat, the playing host and test bots included.
   */
  party?: { pack: string; grant: string; min: number; max: number }
  /** A test party (dev's "Test a game"; Rehearsal only): its game may be one that is hidden, as on the Try page. */
  testing?: boolean
}

/** The Points format's session (Party): the fixed roster, the totals and the rounds so far. */
interface PointsRecord {
  /** The roster: participant ids (the playing organizer first), fixed at the start. */
  roster: string[]
  /** Index of the round in the playlist being played or revealed. */
  index: number
  /** Totals after the revealed rounds, doubled (half points are whole). */
  totals: Record<string, number>
  /** The closed round's points, waiting for or shown in its reveal. */
  pending: RoundPoints | null
  /** The end, once the final standings are shown. */
  end: PartyEnd | null
}

interface StoredEntry {
  sub: unknown
  /** What the owner sees while the round is open (never the outcome). */
  locked: unknown
  /** The game's view of it at the reveal, outcome included: made at the close, from every entry. */
  view: unknown
  timeMs: number
}

interface OpenRound {
  played: number
  spec: RoundSpec
  gameId: string
  def: GameServer
  task: unknown
  publicTask: unknown
  openedAt: number
  deadline: number
  durationMs: number
  /** Viewer ids in the round. */
  viewers: Set<string>
  /** The Host (Stream) or the organizer (Party, when playing too) plays this round. */
  hostPlays: boolean
  entries: Map<string, StoredEntry>
  connectedAtOpen: Set<string>
  cancel: (() => void) | null
  closed: boolean
  /** Each participant's private state in the game (games with actions), by id. */
  states: Map<string, unknown>
  /** Cancels the checkpoint timers. */
  cancelCheckpoints: Array<() => void>
  /** Outcomes and the game's picture, from the close. */
  outcomes: Map<string, Outcome> | null
}

interface GameRecord {
  id: string
  /** The rules engine's state: moves on when a round closes. */
  state: GameState
  /** The state as of the last reveal: what snapshots are built from. */
  shown: GameState
  rematchOf: string | null
  viewers: Set<string>
  bots: number
  /** Result of the last closed round, waiting for or shown in the reveal. */
  result: RoundResult | null
  revealCache: PublicReveal | null
  finalCache: FinalView | null
  you: Map<string, RevealView['you']>
  /** When the current reveal was shown (null before it). */
  revealedAt: number | null
  /** Enrolled viewers who were connected at some moment during the game. */
  everConnected: Set<string>
  /** When each eliminated viewer was told: the reveal of the round that put them out. */
  eliminatedAt: Map<string, number>
  format: FormatId
  /** The Points format's session; null in Elimination (whose `state` then plays the rules). */
  points: PointsRecord | null
}

export type ActionResult<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode; message?: string }

const hex = (n: number, digits: number): string => (n >>> 0).toString(16).padStart(8, '0').slice(-digits)

/** The stage lists this many participants by label with their progress; the rest are counted. */
const PROGRESS_LIST = 24

const RUNNING: ReadonlySet<Phase> = new Set(['round-open', 'round-closed', 'revealed', 'final-open', 'final-closed'])

interface Context {
  viewersJoined: number
  botsJoined: number
  lateViewers: number
  remaining: Set<string>
  /** A party opened from a TV: its lobby, the same for everyone. */
  party: PartyLobby | null
}

export class Room {
  readonly code: string
  readonly mode: RoomMode
  readonly host: Player
  readonly createdAt: number
  readonly control: ControlAuth
  readonly preset: RoomPreset
  readonly format: FormatId
  /** The games in order. Stream: qualifying rounds go through all but the last; the final plays the last. Party: one round each. */
  readonly playlist: readonly string[]
  /** The room asks for names. */
  readonly names: boolean
  /** Party: the organizer plays too (from the control page). */
  hostPlays = false
  /** A Try room: its seed (see RoomOptions.trial). */
  readonly trial: { seed: number } | null
  /** A party opened from a TV (see RoomOptions.party), or null. */
  readonly party: { readonly pack: string; readonly grant: string; readonly min: number; readonly max: number } | null
  /** A test party (see RoomOptions.testing). */
  readonly testing: boolean
  /** Its seats by place, holding player ids: nobody's place changes while they have it. */
  private readonly seats: Array<string | null>
  phase: Phase = 'lobby'
  /** Last time anything happened in the room (a message, a connection); rooms expire on it. */
  lastActivity: number
  private readonly players = new Map<string, Player>()
  private readonly byToken = new Map<string, Player>()
  /** Viewers who ever joined: numbers the generated labels. */
  private viewerCount = 0
  /** Device tokens that opened the controls: they cannot also join as viewers. */
  private readonly hostDevices = new Set<string>()
  private game: GameRecord | null = null
  private round: OpenRound | null = null
  private lastPhaseChange: number
  private readonly deps: RoomDeps
  /** Server-run test bots (Rehearsal rooms), made on the first "Add test bots". */
  private serverBots: ServerBots | null = null
  listener: RoomListener | null = null

  constructor(code: string, deps: RoomDeps, options: RoomOptions) {
    const playlist = options.playlist ?? (options.game ? [options.game] : [])
    if (playlist.length === 0) throw new Error('A room needs a playlist')
    for (const id of playlist) if (!deps.games.get(id)) throw new Error(`No game ${id}`)
    if (options.trial && options.mode !== 'rehearsal') throw new Error('A Try room is a Rehearsal room')
    if (options.testing && (options.mode !== 'rehearsal' || !deps.devTools)) throw new Error('A test party is a Rehearsal room on dev')
    if (options.party && options.preset !== 'party') throw new Error('Only a Party room has seats')
    if (!deps.devTools && (options.mode !== 'measured' || (options.preset === 'party' && !options.party)))
      throw new Error('This server only has ordinary rooms and parties opened from a TV')
    this.code = code
    this.deps = deps
    this.mode = options.mode
    this.trial = options.trial ? { seed: options.trial.seed >>> 0 } : null
    this.party = options.party ? { ...options.party } : null
    this.testing = options.testing === true
    this.seats = Array.from({ length: options.party?.max ?? 0 }, () => null)
    this.preset = options.preset ?? 'stream'
    this.format = this.preset === 'party' ? 'points' : 'elimination'
    this.playlist = [...playlist]
    this.names = options.names ?? this.preset === 'party'
    this.createdAt = deps.now()
    this.lastActivity = this.createdAt
    this.lastPhaseChange = this.createdAt
    this.control = new ControlAuth(options.controlSecret, deps.now, options.maxControlSessions)
    this.host = this.addPlayer('', 'host', false)
    deps.log({
      type: 'room_created',
      room: code,
      mode: this.mode,
      preset: this.preset,
      format: this.format,
      playlist: [...this.playlist],
      names: this.names,
      ...(this.trial ? { try: true } : {}),
      ...(this.party ? { fromTv: true } : {}),
    })
  }

  /** The first game of the playlist (what the lobby shows). */
  get gameIdToPlay(): string {
    return this.playlist[0] as string
  }

  touch(): void {
    this.lastActivity = this.deps.now()
  }

  /* ---------- Players ---------- */

  get size(): number {
    return this.players.size
  }

  get gameId(): string | null {
    return this.game?.id ?? null
  }

  playerByToken(token: string): Player | undefined {
    return this.byToken.get(token)
  }

  player(id: string): Player | undefined {
    return this.players.get(id)
  }

  allPlayers(): IterableIterator<Player> {
    return this.players.values()
  }

  connectedCount(): number {
    let n = 0
    for (const p of this.players.values()) if (p.connected) n++
    return n
  }

  private addPlayer(token: string, role: 'host' | 'viewer', bot: boolean): Player {
    let id = ''
    do id = `${role === 'host' ? 'h' : 'p'}${hex(this.deps.random32(), 8)}`
    while (this.players.has(id))
    // Labels are generated (Stream rooms show no free-text names): "Lurker #N" in join order.
    if (role === 'viewer') this.viewerCount++
    // Only a room with names can have someone who typed such a label.
    const generated = generatedLabel(this.viewerCount)
    const label = role === 'host' ? 'Host' : this.names ? labelFor(generated, this.shownLabels()) : generated
    const p: Player = { id, token, role, bot, label, name: null, connected: false, lastSeen: this.deps.now(), lastResult: null }
    this.players.set(id, p)
    if (token) this.byToken.set(token, p)
    return p
  }

  /** Rooms with names: a player gives (or changes, in the lobby) their name. Returns their label. */
  setName(player: Player, raw: unknown): ActionResult<{ label: string }> {
    if (!this.names || player.role !== 'viewer') return { ok: false, error: 'bad-request' }
    const name = cleanName(raw)
    if (!name) return { ok: false, error: 'bad-name' }
    // A name is set once a game is running only by someone who has none yet (a late joiner), or no seat any more.
    if (player.name !== null && this.phase !== 'lobby' && this.hasSeat(player)) return { ok: false, error: 'wrong-phase' }
    if (!this.takeSeat(player)) return { ok: false, error: 'room-full' }
    this.nameAs(player, name)
    this.touch()
    this.listener?.all()
    return { ok: true, label: player.label }
  }

  /** Party: the organizer plays too (with a name), or stops playing; in the lobby only. */
  setHostPlays(raw: unknown): ActionResult<{ label: string }> {
    if (this.format !== 'points') return { ok: false, error: 'bad-request' }
    if (this.phase !== 'lobby') return { ok: false, error: 'wrong-phase' }
    if (raw === null) {
      this.hostPlays = false
      this.host.name = null
      this.host.label = 'Host'
      const at = this.seats.indexOf(this.host.id)
      if (at >= 0) this.seats[at] = null
    } else {
      const name = cleanName(raw)
      if (!name) return { ok: false, error: 'bad-name' }
      if (!this.takeSeat(this.host)) return { ok: false, error: 'room-full' }
      this.hostPlays = true
      this.nameAs(this.host, name)
    }
    this.touch()
    this.listener?.all()
    return { ok: true, label: this.host.label }
  }

  /** The labels others see now, without `except`'s own. An organizer who does not play is shown to nobody by label. */
  private shownLabels(except?: Player): string[] {
    return [...this.players.values()].filter((p) => p !== except && (p.role === 'viewer' || this.host.name !== null)).map((p) => p.label)
  }

  /**
   * Gives one participant a name, and a label nobody else in the room is shown with ("Anna (2)").
   * Everyone else keeps theirs; giving the same name again keeps the label too.
   */
  private nameAs(p: Player, name: string): void {
    if (p.name === name) return
    p.name = name
    p.label = labelFor(name, this.shownLabels(p))
  }

  /* ---------- Seats (a party opened from a TV) ---------- */

  /** Here for the next start: connected, or gone for less than ABSENT_DROP_MS (a phone that locked its screen). */
  private isPresent(p: Player): boolean {
    return p.connected || this.deps.now() - p.lastSeen < ABSENT_DROP_MS
  }

  /** A place nobody has, or whose holder has been gone too long. Nobody loses theirs in the middle of a game they play. */
  private isFree(id: string | null): boolean {
    const p = id === null ? undefined : this.players.get(id)
    if (!p) return true
    if (p === this.host || this.isPresent(p)) return false
    return !(RUNNING.has(this.phase) && this.game?.points?.roster.includes(p.id))
  }

  private hasSeat(p: Player): boolean {
    return !this.party || this.seats.includes(p.id)
  }

  /** Gives `p` a seat: the one they have, else the first free place. False when every seat is taken. Rooms without seats have room. */
  private takeSeat(p: Player): boolean {
    if (this.hasSeat(p)) return true
    const at = this.seats.findIndex((id) => this.isFree(id))
    if (at < 0) return false
    this.seats[at] = p.id
    return true
  }

  private partyLobby(): PartyLobby | null {
    if (!this.party) return null
    const { pack, min, max } = this.party
    const seats = this.seats.map((id) => {
      const p = id === null || this.isFree(id) ? undefined : this.players.get(id)
      return p ? { label: p.label, host: p === this.host } : null
    })
    const seated = seats.filter((s) => s !== null).length
    return { pack, rounds: this.playlist.length, min, max, seated, missing: Math.max(0, min - seated), host: this.hostPlays ? this.host.label : null, seats }
  }

  private partyPhone(p: Player, lobby: PartyLobby | null): PartyPhone | null {
    if (!lobby) return null
    const { pack, rounds, host, seats, max, seated } = lobby
    const testBots = this.deps.devTools && this.mode === 'rehearsal' ? max - seated : null
    return {
      pack,
      rounds,
      host,
      seated: this.seats.includes(p.id),
      full: !seats.includes(null),
      hosting: p === this.host ? { ...lobby, playing: this.hostPlays, testBots } : null,
    }
  }

  /** A device that opened the Host's controls. */
  registerHostDevice(token: string): void {
    this.hostDevices.add(token)
  }

  /** A viewer opens the join link. Returns the player (existing for a known device). */
  join(token: string, maxPlayers: number, options: { bot?: boolean } = {}): ActionResult<{ player: Player }> {
    if (this.hostDevices.has(token)) return { ok: false, error: 'host-device' }
    const bot = options.bot === true
    if (bot && (this.mode !== 'rehearsal' || !this.deps.devTools)) return { ok: false, error: 'measured-room' }
    const known = this.byToken.get(token)
    if (known) return { ok: true, player: known }
    if (this.players.size >= maxPlayers) return { ok: false, error: 'room-full' }
    const p = this.addPlayer(token, 'viewer', bot)
    const late = this.game !== null && this.phase !== 'lobby'
    this.touch()
    this.deps.log({ type: 'viewer_joined', room: this.code, player: p.id, late, bot, game: late ? (this.game?.id ?? null) : null })
    return { ok: true, player: p }
  }

  /**
   * "Add test bots": `count` bots that run inside the server and play every round they are in with
   * the round's game bot (room-bots.ts). Rehearsal rooms only. Bots added during a game play from
   * the next one, like any late joiner. Each is labelled "Bot N". In a party they take the free seats.
   */
  addServerBots(count: unknown, maxPlayers: number): ActionResult<{ added: number }> {
    if (this.mode !== 'rehearsal' || !this.deps.devTools) return { ok: false, error: 'measured-room' }
    if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > MAX_BOTS_PER_ADD) return { ok: false, error: 'bad-request' }
    const lobby = this.partyLobby()
    const n = Math.min(count as number, lobby ? lobby.max - lobby.seated : Number.POSITIVE_INFINITY)
    if (n < 1 || this.players.size + n > maxPlayers) return { ok: false, error: 'room-full' }
    if (!this.serverBots) this.serverBots = new ServerBots(this.botRoom(), this.trial?.seed ?? this.deps.random32())
    const late = this.game !== null && this.phase !== 'lobby'
    for (let i = 0; i < n; i++) {
      const p = this.addPlayer('', 'viewer', true)
      this.takeSeat(p)
      this.nameAs(p, `Bot ${this.serverBots.add(p.id)}`)
      this.deps.log({ type: 'viewer_joined', room: this.code, player: p.id, late, bot: true, serverRun: true, game: late ? (this.game?.id ?? null) : null })
      this.setConnected(p, true)
    }
    this.touch()
    this.listener?.all()
    return { ok: true, added: n }
  }

  /** What a server-run bot may use: the room's own actions and the views a phone gets. */
  private botRoom(): BotRoom {
    return {
      schedule: (fn, ms) => this.deps.schedule(fn, ms),
      bot: (game) => this.deps.games.bot(game),
      isOpen: (played) => this.round !== null && this.round.played === played && !this.round.closed,
      view: (id, played) => (this.round && this.round.played === played ? this.mineOf(this.round, id) : null),
      act: (id, played, action) => this.act(id, played, action),
      submit: (id, played, input) => this.submit(id, played, input),
    }
  }

  setConnected(player: Player, connected: boolean): void {
    if (player.connected === connected) return
    player.connected = connected
    player.lastSeen = this.deps.now()
    this.touch()
    const g = this.game
    const running = RUNNING.has(this.phase)
    this.deps.log({
      type: 'connection',
      room: this.code,
      player: player.id,
      role: player.role,
      connected,
      phase: this.phase,
      game: g?.id ?? null,
    })
    if (connected && running && g?.viewers.has(player.id)) g.everConnected.add(player.id)
    if (this.party && player.role === 'viewer') {
      // Back after their seat was given away: a free one is theirs again. Gone: the lobby shows it once it counts.
      if (connected && player.name !== null) this.takeSeat(player)
      if (!connected) this.deps.schedule(() => this.listener?.all(), ABSENT_DROP_MS + 1)
    }
    this.listener?.public()
    // A disconnected player never keeps a round open.
    if (!connected && player.role === 'viewer') this.closeIfEveryoneLocked()
  }

  /** Viewers who would play if a game started now: connected, or gone for less than ABSENT_DROP_MS; in a party those with a seat, by place. */
  eligibleViewers(): Player[] {
    const all = this.party ? this.seats.flatMap((id) => this.players.get(id ?? '') ?? []) : [...this.players.values()]
    return all.filter((p) => p.role === 'viewer' && this.isPresent(p))
  }

  statusOf(p: Player, remaining?: ReadonlySet<string>): PlayerStatus {
    const g = this.game
    if (!g || this.phase === 'lobby') return 'waiting'
    // The host of a party, on the host's own phone.
    if (p === this.host) return g.points?.roster.includes(p.id) ? 'playing' : 'late'
    if (!g.viewers.has(p.id)) return 'late'
    const shown = g.shown
    if (shown.challenger === p.id && (shown.phase === 'final' || shown.phase === 'finished')) return 'challenger'
    const stillIn = remaining ? remaining.has(p.id) : shown.remaining.includes(p.id)
    return stillIn ? 'playing' : 'out'
  }

  /* ---------- Host actions ---------- */

  start(): ActionResult {
    if (this.phase !== 'lobby') return { ok: false, error: 'wrong-phase' }
    return this.beginGame(null)
  }

  /** Play again after `gameId`. A repeated press (the rematch already started) does nothing. */
  playAgain(gameId?: string): ActionResult<{ already?: boolean }> {
    const g = this.game
    if (!g) return { ok: false, error: 'wrong-phase' }
    if (gameId !== undefined && g.rematchOf === gameId) return { ok: true, already: true }
    if (this.phase !== 'finished' || (gameId !== undefined && g.id !== gameId)) return { ok: false, error: 'wrong-phase' }
    return this.beginGame(g.id)
  }

  /**
   * A Try room's "Play this round again": the session starts over from the same seed, so the first
   * round has the same task; every earlier move is cleared and the server-run bots make the same
   * choices as before. Allowed at any moment after the start.
   */
  tryAgain(gameId: string): ActionResult {
    const g = this.game
    if (!this.trial) return { ok: false, error: 'bad-request' }
    if (!g || this.phase === 'lobby') return { ok: false, error: 'wrong-phase' }
    // A repeated press for a session already restarted does nothing.
    if (g.id !== gameId) return { ok: true }
    const round = this.round
    if (round) {
      round.closed = true
      round.cancel?.()
      for (const c of round.cancelCheckpoints) c()
    }
    this.serverBots?.stop()
    this.deps.log({ type: 'try_again', room: this.code, previousGame: g.id })
    return this.beginGame(null)
  }

  /**
   * Checks the playlist before a start: every game is still here, plays in rooms and in this room's
   * format, and the roster is large enough for each game's smallest number of entries.
   */
  playlistProblem(rosterSize: number): ErrorCode | null {
    for (const id of this.playlist) {
      const def = this.deps.games.get(id)
      if (!def?.facts.modes.includes('room') || !def.facts.formats.includes(this.format)) return 'no-game'
      // A hidden game stops new sessions at once (a Try room or a dev test party may play it); a running one finishes.
      if (!this.trial && !this.testing && this.deps.visible && !this.deps.visible(id)) return 'game-hidden'
      if (rosterSize < def.facts.minEntries) return 'roster-too-small'
    }
    return null
  }

  private beginGame(rematchOf: string | null): ActionResult {
    const viewers = this.eligibleViewers()
    // The roster is fixed now: in Party the organizer is in it when playing too.
    const party = this.format === 'points'
    const rosterSize = viewers.length + (party && this.hostPlays ? 1 : 0)
    // A party's seats are counted again at every start, whatever the host's phone shows.
    if (this.party && rosterSize < this.party.min) return { ok: false, error: 'too-few-players' }
    if (this.party && rosterSize > this.party.max) return { ok: false, error: 'room-full' }
    if (viewers.length === 0 && !(party && this.hostPlays)) return { ok: false, error: 'no-viewers' }
    const problem = this.playlistProblem(rosterSize)
    if (problem) return { ok: false, error: problem }
    const id = `g${hex(this.deps.random32(), 8)}`
    // A Try room starts every session from its own seed: the same draws, the same tasks.
    const seed = this.trial ? this.trial.seed : this.deps.random32()
    const viewerIds = viewers.map((v) => v.id)
    // Elimination plays the rules engine; Points keeps its own record and a plain state that numbers the rounds.
    const state: GameState = party
      ? {
          seed: seed >>> 0,
          viewers: viewerIds,
          plan: [],
          stage: 0,
          played: 0,
          replay: false,
          remaining: viewerIds,
          history: {},
          hostSaves: 0,
          phase: 'qualifying',
          challenger: null,
          final: null,
        }
      : newGame(seed, viewerIds)
    for (const p of this.players.values()) p.lastResult = null
    if (rematchOf) this.deps.log({ type: 'play_again', room: this.code, previousGame: rematchOf, game: id })
    const connected = viewers.filter((v) => v.connected).map((v) => v.id)
    const bots = viewers.filter((v) => v.bot).map((v) => v.id)
    const roster = [...(party && this.hostPlays ? [this.host.id] : []), ...viewerIds]
    this.game = {
      id,
      state,
      shown: state,
      rematchOf,
      viewers: new Set(state.viewers),
      bots: bots.length,
      result: null,
      revealCache: null,
      finalCache: null,
      you: new Map(),
      revealedAt: null,
      everConnected: new Set(connected),
      eliminatedAt: new Map(),
      format: this.format,
      points: party ? { roster, index: 0, totals: Object.fromEntries(roster.map((r) => [r, 0])), pending: null, end: null } : null,
    }
    this.touch()
    this.deps.log({
      type: 'game_started',
      room: this.code,
      mode: this.mode,
      game: id,
      format: this.format,
      preset: this.preset,
      playlist: [...this.playlist],
      n: state.viewers.length,
      plan: [...state.plan],
      rematchOf,
      players: [...state.viewers],
      hostPlays: party ? this.hostPlays : true,
      connected,
      bots,
      seed,
    })
    this.openRound()
    return { ok: true }
  }

  /** Reveals the closed round `played` of game `gameId`. Revealing it again does nothing. */
  reveal(gameId: string, played: number): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round || g.id !== gameId) return { ok: false, error: 'wrong-phase' }
    if (played < round.played) return { ok: true, already: true }
    if (played > round.played) return { ok: false, error: 'wrong-round' }
    if (this.phase === 'revealed' || this.phase === 'finished') return { ok: true, already: true }
    if (this.phase !== 'round-closed' && this.phase !== 'final-closed') return { ok: false, error: 'wrong-phase' }
    if (this.deps.now() - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    this.showResult()
    return { ok: true }
  }

  /** Opens the round after the revealed round `played`. Opening it again does nothing. */
  next(gameId: string, played: number): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round || g.id !== gameId) return { ok: false, error: 'wrong-phase' }
    if (round.played > played) return { ok: true, already: true }
    if (round.played < played || this.phase !== 'revealed') return { ok: false, error: 'wrong-phase' }
    if (this.deps.now() - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    // Points: after the last round's reveal come the final standings; otherwise the next playlist entry.
    if (g.points) {
      if (g.points.index >= this.playlist.length - 1) {
        this.showStandings()
        return { ok: true }
      }
      g.points.index++
    }
    this.openRound()
    return { ok: true }
  }

  /** The one action of the moment (tests and the simulation): reveal, or open the next round. */
  advance(): ActionResult<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round) return { ok: false, error: 'wrong-phase' }
    if (this.phase === 'revealed') return this.next(g.id, round.played)
    if (this.phase === 'round-closed' || this.phase === 'final-closed') return this.reveal(g.id, round.played)
    return { ok: false, error: 'wrong-phase' }
  }

  /* ---------- Rounds ---------- */

  private setPhase(phase: Phase): void {
    this.phase = phase
    this.lastPhaseChange = this.deps.now()
    this.touch()
  }

  /**
   * The game of the round about to open. Points: the playlist entry of the round. Elimination: the
   * final plays the last entry; qualifying rounds go through the others in order (again from the
   * first when there are more rounds than entries); a replay plays its round's entry again; with one
   * entry every round plays it. When one viewer is left and the rules skip to the final, the final
   * still plays the last entry.
   */
  private gameFor(spec: RoundSpec): { id: string; def: GameServer } {
    const list = this.playlist
    const g = this.game
    let id: string
    if (g?.points) id = list[g.points.index] as string
    else if (spec.kind === 'final' || list.length === 1) id = list[list.length - 1] as string
    else id = list[(spec.number - 1) % (list.length - 1)] as string
    return { id, def: this.deps.games.get(id) as GameServer }
  }

  /** The round about to open: the rules engine's in Elimination, the playlist's in Points. */
  private specOf(g: GameRecord): RoundSpec {
    if (!g.points) return currentRound(g.state)
    return {
      kind: 'qualifying',
      number: g.points.index + 1,
      replay: false,
      viewers: g.state.viewers,
      places: 0,
      seed: taskSeedFor(g.state.seed, g.state.played),
      lastPlanned: g.points.index === this.playlist.length - 1,
    }
  }

  private openRound(): void {
    const g = this.game as GameRecord
    const planned = this.specOf(g)
    // A Try room's first round plays the chosen task seed.
    const spec = this.trial && g.state.played === 0 ? { ...planned, seed: this.trial.seed } : planned
    const now = this.deps.now()
    const viewers = new Set(spec.viewers)
    const connectedAtOpen = new Set<string>()
    for (const id of viewers) if (this.players.get(id)?.connected) connectedAtOpen.add(id)
    const { id: gameId, def } = this.gameFor(spec)
    const task = def.task(spec.seed)
    const durationMs = this.deps.roundMs ?? def.facts.roundMs
    const round: OpenRound = {
      played: g.state.played,
      spec,
      gameId,
      def,
      task,
      publicTask: def.publicTask(task),
      openedAt: now,
      deadline: now + durationMs,
      durationMs,
      viewers,
      entries: new Map(),
      connectedAtOpen,
      cancel: null,
      closed: false,
      states: new Map(),
      cancelCheckpoints: [],
      outcomes: null,
      hostPlays: g.points ? g.points.roster.includes(this.host.id) : true,
    }
    this.round = round
    g.result = null
    g.revealCache = null
    g.finalCache = null
    g.revealedAt = null
    g.you = new Map()
    this.setPhase(spec.kind === 'final' ? 'final-open' : 'round-open')
    if (round.played > 0 || spec.kind === 'final') this.logConnections(spec.kind === 'final' ? 'final' : 'round')
    if (spec.kind === 'final') this.logWaits(now)
    this.deps.log({
      type: 'round_opened',
      room: this.code,
      game: g.id,
      minigame: gameId,
      played: round.played,
      kind: spec.kind,
      number: spec.number,
      replay: spec.replay,
      seed: spec.seed,
      players: viewers.size,
      places: spec.places,
      connected: connectedAtOpen.size,
    })
    // A confirmation counts if it arrives within graceMs after the clock's zero; the round closes
    // one millisecond after that.
    round.cancel = this.deps.schedule(() => this.closeRound(), durationMs + this.deps.graceMs + 1)
    // The game's checkpoints (scaled with the round when ROUND_MS overrides its length).
    for (const cp of def.checkpoints ?? []) {
      const at = Math.round((cp.atMs * durationMs) / def.facts.roundMs)
      round.cancelCheckpoints.push(this.deps.schedule(() => this.checkpoint(round, cp), at))
    }
    this.serverBots?.roundOpened({
      played: round.played,
      game: gameId,
      task: round.publicTask,
      seed: spec.seed,
      durationMs,
      checkpointsMs: this.checkpointsOf(round),
      participants: this.participants(round),
    })
    this.listener?.all()
  }

  /** A participant's own private view of their state (sent to them only), or null. */
  private mineOf(round: OpenRound, id: string): unknown | null {
    if (!round.def.privateView) return null
    return round.def.privateView(round.task, this.stateOf(round, id), { solo: false })
  }

  /** Public progress words for the stage: the game's word, or "locked" once a participant has locked. */
  private progressOf(round: OpenRound): RoundProgress | null {
    const def = round.def
    if (!def.progress) return null
    const counts: Record<string, number> = {}
    const players: RoundProgress['players'] = []
    let more = 0
    for (const id of this.participants(round)) {
      const word = round.entries.has(id) ? 'locked' : def.progress(round.task, this.stateOf(round, id))
      counts[word] = (counts[word] ?? 0) + 1
      if (players.length < PROGRESS_LIST) players.push({ label: this.players.get(id)?.label ?? '', word })
      else more++
    }
    return { counts, players, more }
  }

  /** The round's moments in ms after the opening, as every clock shows them. */
  private checkpointsOf(round: OpenRound): number[] {
    return (round.def.checkpoints ?? []).map((cp) => Math.round((cp.atMs * round.durationMs) / round.def.facts.roundMs))
  }

  /** Everyone in the round, the Host first: the ids that may have a state. */
  private participants(round: OpenRound): string[] {
    return round.hostPlays ? [this.host.id, ...round.viewers] : [...round.viewers]
  }

  /** A participant's state, started on first use. */
  private stateOf(round: OpenRound, id: string): unknown {
    if (!round.states.has(id)) round.states.set(id, round.def.start ? round.def.start(round.task, { solo: false }) : null)
    return round.states.get(id)
  }

  /** A checkpoint: the game changes every participant's state who has not locked (the call at 60 s). */
  private checkpoint(round: OpenRound, cp: { apply(task: unknown, state: unknown): unknown }): void {
    if (round.closed || this.round !== round) return
    for (const id of this.participants(round)) {
      if (round.entries.has(id)) continue
      round.states.set(id, cp.apply(round.task, this.stateOf(round, id)))
    }
    this.listener?.all()
  }

  /** A participant's action before the final submission; the reply goes to the sender only. */
  act(playerId: string, played: number, action: unknown): ActionResult<{ played: number; reply: unknown }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (isHost ? !round.hostPlays : !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    if (!round.def.act) return { ok: false, error: 'no-action' }
    if (round.entries.has(playerId)) return { ok: false, error: 'already-locked' }
    if (this.deps.now() > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    let out: { state: unknown; reply?: unknown; log?: Record<string, unknown> }
    try {
      out = round.def.act(round.task, this.stateOf(round, playerId), action, { solo: false })
    } catch (e) {
      if (e instanceof PlayerError) return { ok: false, error: 'invalid-entry', message: e.message }
      throw e
    }
    round.states.set(playerId, out.state)
    this.touch()
    if (out.log) {
      this.deps.log({
        type: 'action',
        room: this.code,
        game: g.id,
        minigame: round.gameId,
        played,
        player: playerId,
        role: isHost ? 'host' : 'viewer',
        ...out.log,
        timeMs: this.deps.now() - round.openedAt,
      })
    }
    if (isHost) this.listener?.public()
    else this.listener?.players([playerId])
    // The stage's progress words may have changed.
    if (round.def.progress) this.listener?.public()
    return { ok: true, played, reply: out.reply ?? null }
  }

  private logConnections(at: 'round' | 'final'): void {
    const g = this.game as GameRecord
    const count = (ids: Iterable<string>): { connected: number; total: number } => {
      let connected = 0
      let total = 0
      for (const id of ids) {
        total++
        if (this.players.get(id)?.connected) connected++
      }
      return { connected, total }
    }
    const remaining = new Set(g.state.remaining)
    const eliminated = [...g.viewers].filter((id) => !remaining.has(id))
    const late = [...this.players.values()].filter((p) => p.role === 'viewer' && !g.viewers.has(p.id)).map((p) => p.id)
    this.deps.log({
      type: 'connections',
      room: this.code,
      game: g.id,
      played: g.state.played,
      at,
      remaining: count(remaining),
      eliminated: count(eliminated),
      late: count(late),
      host: this.host.connected,
      // At the final, who exactly: the statistics leave out absent viewers.
      ...(at === 'final' ? { eliminatedIds: eliminated, eliminatedConnected: eliminated.filter((id) => this.players.get(id)?.connected) } : {}),
    })
  }

  /** At the final's opening: for each eliminated viewer, the time since they were told they were out. */
  private logWaits(now: number): void {
    const g = this.game as GameRecord
    const waits: Record<string, number> = {}
    for (const [id, at] of g.eliminatedAt) waits[id] = now - at
    this.deps.log({ type: 'elimination_to_final', room: this.code, game: g.id, waits })
  }

  /** A player's final submission. Submissions are final: a second one for the same round returns the first. */
  submit(playerId: string, played: number, input: unknown): ActionResult<{ played: number; locked: unknown }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (isHost ? !round.hostPlays : !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    const existing = round.entries.get(playerId)
    if (existing) return { ok: true, played, locked: existing.locked }
    const now = this.deps.now()
    if (now > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    let sub: unknown
    try {
      sub = round.def.submission(round.task, input, this.stateOf(round, playerId), { solo: false })
    } catch (e) {
      if (e instanceof PlayerError) return { ok: false, error: 'invalid-entry', message: e.message }
      throw e
    }
    const stored: StoredEntry = { sub, locked: round.def.lockedView(round.task, sub), view: null, timeMs: now - round.openedAt }
    round.entries.set(playerId, stored)
    if (round.def.afterLock) round.states.set(playerId, round.def.afterLock(round.task, this.stateOf(round, playerId), sub, { solo: false }))
    this.touch()
    this.deps.log({
      type: 'entry',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      played,
      kind: round.spec.kind,
      player: playerId,
      role: isHost ? 'host' : 'viewer',
      ...(round.def.logEntry?.(round.task, sub) ?? {}),
      timeMs: stored.timeMs,
    })
    if (!this.closeIfEveryoneLocked()) {
      this.listener?.progress()
      if (isHost) this.listener?.public()
    }
    return { ok: true, played, locked: stored.locked }
  }

  /**
   * A round ends early only when the Host and every enrolled player in it who is connected right
   * now have locked a submission. Returns whether it closed.
   */
  private closeIfEveryoneLocked(): boolean {
    const round = this.round
    if (!round || round.closed || (round.hostPlays && !round.entries.has(this.host.id))) return false
    for (const id of round.viewers) if (!round.entries.has(id) && this.players.get(id)?.connected) return false
    this.closeRound()
    return true
  }

  /** The deadline passed, or everybody connected locked. Resolves the round; nothing is shown until the Host reveals it. */
  closeRound(): void {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed) return
    round.closed = true
    round.cancel?.()
    round.cancel = null
    for (const c of round.cancelCheckpoints) c()
    round.cancelCheckpoints = []
    const now = this.deps.now()
    // Participants who did not lock: the game says whether their state is an entry (The Judge's
    // Rule: at least one answered prediction) or "No entry".
    if (round.def.closeEntry) {
      for (const id of this.participants(round)) {
        if (round.entries.has(id) || !round.states.has(id)) continue
        const sub = round.def.closeEntry(round.task, round.states.get(id))
        if (sub === null || sub === undefined) continue
        const stored: StoredEntry = {
          sub,
          locked: round.def.lockedView(round.task, sub),
          view: null,
          timeMs: now - round.openedAt,
        }
        round.entries.set(id, stored)
        this.deps.log({
          type: 'entry',
          room: this.code,
          game: g.id,
          minigame: round.gameId,
          played: round.played,
          kind: round.spec.kind,
          player: id,
          role: id === this.host.id ? 'host' : 'viewer',
          atClose: true,
          ...(round.def.logEntry?.(round.task, sub) ?? {}),
          timeMs: stored.timeMs,
        })
      }
    }
    const subs = new Map<string, unknown>()
    if (round.hostPlays) subs.set(this.host.id, round.entries.get(this.host.id)?.sub ?? null)
    for (const id of round.viewers) subs.set(id, round.entries.get(id)?.sub ?? null)
    const outcomes = round.def.resolve(round.task, subs)
    // The reveal's view of every entry, made now that all of them are in (some games compare them).
    for (const e of round.entries.values()) e.view = round.def.entryView(round.task, e.sub, subs)
    round.outcomes = outcomes
    const entryOf = (id: string): Entry | null => (subs.get(id) === null ? null : (outcomes.get(id) ?? null))
    const viewers: Record<string, Entry | null> = {}
    for (const id of round.viewers) viewers[id] = entryOf(id)
    let result: RoundResult | null = null
    if (g.points) {
      // Points: rank points for the roster; too few valid entries gives nobody points (never a replay).
      const ro = new Map<string, Entry | null>()
      for (const id of g.points.roster) ro.set(id, entryOf(id))
      g.points.pending = roundPoints(g.points.roster, ro, round.def.facts.minEntries)
      g.state = { ...g.state, played: g.state.played + 1 }
    } else {
      const advanced = advanceGame(g.state, { host: entryOf(this.host.id), viewers }, { minEntries: round.def.facts.minEntries })
      g.state = advanced.state
      result = advanced.result
      g.result = result
    }
    let viewerEntries = 0
    let connectedOrEntered = 0
    for (const id of round.viewers) {
      const entered = viewers[id] !== null
      if (entered) viewerEntries++
      if (entered || round.connectedAtOpen.has(id)) connectedOrEntered++
    }
    this.deps.log({
      type: 'round_closed',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      players: round.viewers.size,
      connectedAtOpen: round.connectedAtOpen.size,
      connectedOrCut: connectedOrEntered,
      // Who could have entered: the statistics leave out absent viewers.
      connectedIds: [...round.viewers].filter((id) => viewers[id] !== null || round.connectedAtOpen.has(id)),
      cuts: viewerEntries,
      missed: round.viewers.size - viewerEntries,
      hostCut: entryOf(this.host.id) !== null,
      early: now < round.deadline + this.deps.graceMs,
      durationMs: now - round.openedAt,
    })
    if (g.points?.pending) {
      const pts = g.points.pending
      this.deps.log({
        type: 'points_round',
        room: this.code,
        game: g.id,
        minigame: round.gameId,
        played: round.played,
        number: round.spec.number,
        counted: pts.counted,
        entries: pts.entries,
        minEntries: round.def.facts.minEntries,
        roster: g.points.roster.length,
        places: pts.place,
        points: Object.fromEntries(Object.entries(pts.doubled).map(([id, d]) => [id, d / 2])),
      })
    } else if (result?.kind === 'qualifying') this.logQualifying(result, round)
    else if (result) this.logFinal(result, round)
    this.setPhase(result?.kind === 'final' ? 'final-closed' : 'round-closed')
    this.listener?.all()
  }

  private logged(round: OpenRound, id: string): Record<string, unknown> | null {
    const e = round.entries.get(id)
    if (!e) return null
    return round.def.logEntry?.(round.task, e.sub) ?? {}
  }

  private logQualifying(r: QualifyingResult, round: OpenRound): void {
    const g = this.game as GameRecord
    const base = { room: this.code, game: g.id, played: round.played }
    if (r.replay) {
      this.deps.log({ type: 'nobody_cut', ...base, number: r.number, entries: r.results.length - r.missed.length })
      return
    }
    if (r.tie?.draw) {
      this.deps.log({
        type: 'draw',
        ...base,
        tied: r.tie.tied,
        spots: r.tie.spots,
        candidates: r.tie.draw.candidates,
        drawSpots: r.tie.draw.spots,
        winners: r.tie.draw.winners,
      })
    } else if (r.tie) {
      this.deps.log({ type: 'tie', ...base, tied: r.tie.tied, spots: r.tie.spots, resolvedBy: r.tie.resolvedBy })
    }
    if (r.hostSaved) {
      const last = r.advancing[r.advancing.length - 1]
      this.deps.log({
        type: 'privilege_save',
        ...base,
        hostMissed: r.hostEntry === null,
        hostRank: r.hostEntry ? r.hostEntry.rank : null,
        lastAdvancingRank: r.lastAdvancing ? r.lastAdvancing.rank : null,
        host: this.logged(round, this.host.id),
        lastAdvancing: last ? this.logged(round, last) : null,
        saves: r.hostSaves,
      })
    }
    this.deps.log({ type: 'eliminated', ...base, players: r.eliminated, missed: r.missed, advancing: r.advancing.length, challenger: r.challenger })
  }

  private logFinal(r: FinalResult, round: OpenRound): void {
    const g = this.game as GameRecord
    this.deps.log({
      type: 'final_result',
      room: this.code,
      game: g.id,
      minigame: round.gameId,
      challenger: r.challenger,
      winner: r.winner,
      reason: r.reason,
      capOn: r.capOn,
      hostRank: r.hostEntry ? r.hostEntry.rank : null,
      challengerRank: r.challengerEntry ? r.challengerEntry.rank : null,
      host: this.logged(round, this.host.id),
      challengerEntry: this.logged(round, r.challenger),
      hostSaves: r.hostSaves,
    })
  }

  /** Points: the round's reveal adds its points to the totals (nothing when it did not count). */
  private showPointsRound(g: GameRecord, round: OpenRound, pts: PointsRecord): void {
    const now = this.deps.now()
    const r = pts.pending
    if (r) for (const id of pts.roster) pts.totals[id] = (pts.totals[id] ?? 0) + (r.doubled[id] ?? 0)
    for (const id of pts.roster) {
      const p = this.players.get(id)
      if (p) p.lastResult = { kind: 'qualifying', number: round.spec.number, game: round.gameId, entry: round.entries.get(id)?.view ?? null, advanced: false }
    }
    g.shown = g.state
    g.revealedAt = now
    this.setPhase('revealed')
    this.deps.log({ type: 'revealed', room: this.code, game: g.id, played: round.played, kind: 'qualifying' })
    this.listener?.all()
  }

  /** Points: the final standings, the winner first, then the cap on a clear last place. */
  private showStandings(): void {
    const g = this.game as GameRecord
    const pts = g.points as PointsRecord
    pts.end = partyEnd(pts.roster, pts.totals)
    g.revealedAt = this.deps.now()
    this.setPhase('finished')
    this.deps.log({
      type: 'party_result',
      room: this.code,
      game: g.id,
      roster: pts.roster.length,
      winners: pts.end.winners,
      capOn: pts.end.capOn,
      sharedLast: pts.end.sharedLast,
      allEqual: pts.end.allEqual,
      totals: Object.fromEntries(Object.entries(pts.totals).map(([id, d]) => [id, d / 2])),
      // The session's "still connected at the final standings": who is connected now (ids only).
      connectedIds: [...g.viewers].filter((id) => this.players.get(id)?.connected),
    })
    const absent = [...g.viewers].filter((id) => !g.everConnected.has(id))
    this.deps.log({ type: 'game_ended', room: this.code, game: g.id, absent })
    this.listener?.all()
  }

  /** The reveal: the shown state catches up with the rules engine. */
  private showResult(): void {
    const g = this.game as GameRecord
    const round = this.round as OpenRound
    if (g.points) {
      this.showPointsRound(g, round, g.points)
      return
    }
    const result = g.result as RoundResult
    const now = this.deps.now()
    const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
    if (result.kind === 'qualifying') {
      const advancing = new Set(result.advancing)
      for (const r of result.results) {
        const p = this.players.get(r.id)
        if (p) p.lastResult = { kind: 'qualifying', number: result.number, game: round.gameId, entry: viewOf(r.id), advanced: r.advanced }
      }
      this.host.lastResult = { kind: 'qualifying', number: result.number, game: round.gameId, entry: viewOf(this.host.id), advanced: true }
      const drawCandidates = new Set(result.tie?.draw?.candidates ?? [])
      const drawWinners = new Set(result.tie?.draw?.winners ?? [])
      for (const r of result.results) {
        g.you.set(r.id, {
          entry: viewOf(r.id),
          rank: r.rank,
          advanced: advancing.has(r.id),
          drawn: drawCandidates.has(r.id) ? (drawWinners.has(r.id) ? 'won' : 'lost') : null,
        })
      }
      for (const id of result.eliminated) g.eliminatedAt.set(id, now)
    } else {
      const number = g.state.plan.length
      this.host.lastResult = { kind: 'final', number, game: round.gameId, entry: viewOf(this.host.id), advanced: result.winner !== 'challenger' }
      const ch = this.players.get(result.challenger)
      if (ch) ch.lastResult = { kind: 'final', number, game: round.gameId, entry: viewOf(result.challenger), advanced: result.winner !== 'host' }
    }
    g.shown = g.state
    g.revealedAt = now
    this.setPhase(result.kind === 'final' ? 'finished' : 'revealed')
    this.deps.log({ type: 'revealed', room: this.code, game: g.id, played: round.played, kind: result.kind })
    if (result.kind === 'final') {
      const absent = [...g.viewers].filter((id) => !g.everConnected.has(id))
      this.deps.log({ type: 'game_ended', room: this.code, game: g.id, absent })
    }
    this.listener?.all()
  }

  /** The game's picture of the round, for the reveal: every participant's submission, the marked ones. */
  private showOf(round: OpenRound, marked: ReadonlySet<string>): unknown {
    const subs = new Map<string, unknown>()
    if (round.hostPlays) subs.set(this.host.id, round.entries.get(this.host.id)?.sub ?? null)
    for (const id of round.viewers) subs.set(id, round.entries.get(id)?.sub ?? null)
    return round.def.show(round.task, subs, round.outcomes ?? new Map(), { marked, host: this.format === 'points' ? null : this.host.id })
  }

  /* ---------- Snapshots ---------- */

  snapshotFor(playerId: string): Snapshot {
    return this.buildSnapshot(this.players.get(playerId) as Player, this.context())
  }

  /** Viewer snapshots for many players at once; the counts every snapshot shares are computed once. */
  snapshotsFor(ids: Iterable<string>): Map<string, Snapshot> {
    const ctx = this.context()
    const out = new Map<string, Snapshot>()
    for (const id of ids) {
      const p = this.players.get(id)
      if (p && p.role === 'viewer') out.set(id, this.buildSnapshot(p, ctx))
    }
    return out
  }

  private context(): Context {
    const g = this.game
    let viewersJoined = 0
    let botsJoined = 0
    let lateViewers = 0
    if (this.phase === 'lobby') {
      for (const v of this.eligibleViewers()) {
        viewersJoined++
        if (v.bot) botsJoined++
      }
    } else {
      for (const v of this.players.values()) {
        if (v.role !== 'viewer' || !v.connected) continue
        viewersJoined++
        if (v.bot) botsJoined++
        if (g && !g.viewers.has(v.id)) lateViewers++
      }
    }
    return { viewersJoined, botsJoined, lateViewers, remaining: new Set(g?.shown.remaining ?? []), party: this.partyLobby() }
  }

  /** The game the room plays now (a round exists) or next. */
  private nextGame(): string {
    return this.round?.gameId ?? this.gameIdToPlay
  }

  private buildSnapshot(p: Player, ctx: Context): Snapshot {
    const g = this.game
    return {
      room: this.code,
      phase: this.phase,
      you: { id: p.id, label: p.label, status: this.statusOf(p, ctx.remaining), lastResult: p.lastResult },
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      next: this.nextGame(),
      preset: this.preset,
      format: this.format,
      playlist: [...this.playlist],
      game: g && this.phase !== 'lobby' ? this.gameView(g, p) : null,
      party: this.partyPhone(p, ctx.party),
    }
  }

  private gameView(g: GameRecord, p: Player): GameView {
    const round = this.publicRound()
    const pv = this.pointsView(g)
    return {
      id: g.id,
      n: g.state.viewers.length,
      bots: g.bots,
      plan: [...g.state.plan],
      remaining: g.shown.remaining.length,
      hostSaves: g.shown.hostSaves,
      round: round ? this.roundView(round, p) : null,
      reveal: this.phase === 'revealed' && !g.points ? this.revealView(g, p) : null,
      final: this.phase === 'finished' && !g.points ? this.finalView(g) : null,
      rematch: g.rematchOf !== null,
      format: g.format,
      points: pv ? { ...pv, you: this.pointsYou(g, p.id) } : null,
    }
  }

  /** The Points view: the round being revealed (rows by place, "No entry" last), the standings, the end. */
  private pointsView(g: GameRecord): PointsView | null {
    const pts = g.points
    if (!pts) return null
    const label = (id: string): string => this.players.get(id)?.label ?? ''
    const totals = standings(pts.roster, pts.totals).map((s) => ({ label: label(s.id), total: pointsText(s.doubled), place: s.place }))
    const round = this.round
    let reveal: PointsView['reveal'] = null
    if (this.phase === 'revealed' && round && pts.pending) {
      const r = pts.pending
      const rows = pts.roster
        .map((id, i) => ({ id, i, place: r.place[id] ?? null }))
        .sort((a, b) => (a.place ?? Number.POSITIVE_INFINITY) - (b.place ?? Number.POSITIVE_INFINITY) || a.i - b.i)
        .map(({ id, place }) => ({ label: label(id), entry: round.entries.get(id)?.view ?? null, place, points: pointsText(r.doubled[id] ?? 0) }))
      reveal = {
        number: round.spec.number,
        game: round.gameId,
        seed: round.spec.seed,
        task: round.publicTask,
        show: this.showOf(round, new Set(pts.roster.filter((id) => (r.place[id] ?? null) === 1))),
        counted: r.counted,
        entries: r.entries,
        minEntries: round.def.facts.minEntries,
        rows,
        last: pts.index >= this.playlist.length - 1,
      }
    }
    const end =
      this.phase === 'finished' && pts.end
        ? { winners: pts.end.winners.map(label), cap: pts.end.capOn ? label(pts.end.capOn) : null, sharedLast: pts.end.sharedLast, allEqual: pts.end.allEqual }
        : null
    return { rounds: this.playlist.length, reveal, standings: totals, end }
  }

  /** A participant's own line in the Points view. */
  private pointsYou(g: GameRecord, id: string): PointsYou | null {
    const pts = g.points
    if (!pts?.roster.includes(id)) return null
    const s = standings(pts.roster, pts.totals).find((x) => x.id === id)
    const r = this.phase === 'revealed' ? pts.pending : null
    return {
      round: r ? { entry: this.round?.entries.get(id)?.view ?? null, place: r.place[id] ?? null, points: pointsText(r.doubled[id] ?? 0) } : null,
      total: pointsText(s?.doubled ?? 0),
      place: s?.place ?? pts.roster.length,
    }
  }

  private publicRound(): PublicRound | null {
    const round = this.round
    if (!round) return null
    const open = !round.closed
    return {
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      replay: round.spec.replay,
      lastPlanned: round.spec.lastPlanned,
      places: round.spec.places,
      game: round.gameId,
      seed: round.spec.seed,
      task: round.publicTask,
      durationMs: round.durationMs,
      endsInMs: open ? Math.max(0, round.deadline - this.deps.now()) : 0,
      open,
      lockedCount: round.entries.size,
      playerCount: round.viewers.size + (round.hostPlays ? 1 : 0),
      hostLocked: round.entries.has(this.host.id),
      checkpointsMs: this.checkpointsOf(round),
      progress: this.progressOf(round),
    }
  }

  private roundView(base: PublicRound, p: Player): RoundView {
    const round = this.round as OpenRound
    const yours = round.entries.get(p.id)
    const plays = p === this.host ? round.hostPlays : round.viewers.has(p.id)
    return { ...base, youPlay: plays, yours: yours ? yours.locked : null, mine: plays ? this.mineOf(round, p.id) : null }
  }

  private revealView(g: GameRecord, p: Player): RevealView | null {
    const pub = this.publicReveal(g)
    return pub ? { ...pub, you: g.you.get(p.id) ?? null } : null
  }

  private publicReveal(g: GameRecord): PublicReveal | null {
    const result = g.result
    const round = this.round
    if (this.phase !== 'revealed' || !result || result.kind !== 'qualifying' || !round) return null
    if (!g.revealCache) {
      const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
      const advancing = new Set(result.advancing)
      const viewerEntries: Array<{ entry: unknown; advanced: boolean }> = []
      for (const r of result.results) {
        const e = round.entries.get(r.id)
        if (e && r.entry) viewerEntries.push({ entry: e.view, advanced: advancing.has(r.id) })
      }
      const ranked = result.results.filter((r) => r.entry)
      const deciding = result.next === 'final' && !result.replay
      g.revealCache = {
        played: round.played,
        number: result.number,
        game: round.gameId,
        seed: round.spec.seed,
        task: round.publicTask,
        replay: result.replay,
        places: result.places,
        players: round.viewers.size,
        entries: ranked.length,
        missedCount: result.missed.length,
        advancing: result.advancing.length,
        eliminated: result.eliminated.length,
        host: viewOf(this.host.id),
        hostSaved: result.hostSaved,
        hostSaves: result.hostSaves,
        lastAdvancing: result.advancing.length ? viewOf(result.advancing[result.advancing.length - 1] as string) : null,
        best: ranked.length ? viewOf((ranked[0] as { id: string }).id) : null,
        lines: deciding || viewerEntries.length <= 8 ? viewerEntries : null,
        show: this.showOf(round, advancing),
        tie: result.tie
          ? {
              tied: result.tie.tied.length,
              spots: result.tie.spots,
              method: result.tie.resolvedBy,
              drawFrom: result.tie.draw ? result.tie.draw.candidates.length : null,
              drawSpots: result.tie.draw ? result.tie.draw.spots : null,
            }
          : null,
        next: result.next,
        remaining: g.state.remaining.length,
      }
    }
    return g.revealCache
  }

  private finalView(g: GameRecord): FinalView | null {
    const result = g.result
    const round = this.round
    if (this.phase !== 'finished' || !result || result.kind !== 'final' || !round) return null
    if (!g.finalCache) {
      const viewOf = (id: string): unknown | null => round.entries.get(id)?.view ?? null
      const winners = new Set<string>()
      if (result.winner !== 'challenger') winners.add(this.host.id)
      if (result.winner !== 'host') winners.add(result.challenger)
      g.finalCache = {
        played: round.played,
        game: round.gameId,
        seed: round.spec.seed,
        task: round.publicTask,
        host: viewOf(this.host.id),
        challenger: viewOf(result.challenger),
        show: this.showOf(round, winners),
        winner: result.winner,
        reason: result.reason,
        capOn: result.capOn,
        hostSaves: result.hostSaves,
      }
    }
    return g.finalCache
  }

  /** What may be on stream. */
  stageSnapshot(): StageSnapshot {
    const ctx = this.context()
    const g = this.game
    let game: PublicGame | null = null
    if (g && this.phase !== 'lobby') {
      game = {
        id: g.id,
        n: g.state.viewers.length,
        bots: g.bots,
        plan: [...g.state.plan],
        remaining: g.shown.remaining.length,
        hostSaves: g.shown.hostSaves,
        rematch: g.rematchOf !== null,
        round: this.publicRound(),
        reveal: g.points ? null : this.publicReveal(g),
        final: g.points ? null : this.finalView(g),
        format: g.format,
        points: this.pointsView(g),
        revealAgeMs: g.revealedAt === null ? null : this.deps.now() - g.revealedAt,
      }
    }
    return {
      room: this.code,
      mode: this.mode,
      preset: this.preset,
      format: this.format,
      playlist: [...this.playlist],
      phase: this.phase,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      next: this.nextGame(),
      names: this.names ? this.lobbyNames() : null,
      game,
      party: ctx.party,
    }
  }

  /** With names on: the labels of who would play (the lobby) or who plays, in join order, the playing organizer first. */
  private lobbyNames(): string[] {
    const g = this.game
    if (g?.points && this.phase !== 'lobby') return g.points.roster.map((id) => this.players.get(id)?.label ?? '')
    const viewers = this.eligibleViewers().filter((p) => p.name !== null)
    return [...(this.hostPlays ? [this.host.label] : []), ...viewers.map((p) => p.label)]
  }

  /** The Host's control: the stage's view plus the Host's own submission. */
  controlSnapshot(controllers: number): ControlSnapshot {
    const round = this.round
    const mine = round && this.game ? round.entries.get(this.host.id) : undefined
    return {
      ...this.stageSnapshot(),
      yours: mine && round ? { played: round.played, locked: mine.locked } : null,
      mine: round && this.game ? this.mineOf(round, this.host.id) : null,
      hostPlays: round && this.game && this.phase !== 'lobby' ? round.hostPlays : this.format !== 'points' || this.hostPlays,
      controllers,
      trial: this.trial !== null,
    }
  }

  /** The live counter for the stage and the control during a round. */
  progress(): Progress {
    const r = this.round
    const ctx = this.context()
    return {
      played: r?.played ?? -1,
      lockedCount: r?.entries.size ?? 0,
      playerCount: r ? r.viewers.size + (r.hostPlays ? 1 : 0) : 0,
      hostLocked: r ? r.entries.has(this.host.id) : false,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
    }
  }

  /** Stops the round timer (the room is being removed). */
  dispose(): void {
    this.round?.cancel?.()
    for (const c of this.round?.cancelCheckpoints ?? []) c()
    this.serverBots?.stop()
  }
}
