/**
 * One room: the Host, the viewers, the phases and the clock. The server is authoritative: it owns
 * the seed, the cakes, the deadlines and every score. Clients send a cut position; the room counts
 * the pixels with the same cake generator the phones use.
 *
 * Phases: lobby -> round-open -> round-closed -> revealed -> (next round ...) -> final-open ->
 * final-closed -> finished -> (play again) -> round-open ...
 *
 * Hidden information. When a round closes the rules engine moves the game on at once, but every
 * snapshot is built from the state as of the last reveal (`shown`), so nobody (the Host included)
 * learns a score, a split, the privilege outcome or who is out before the Host reveals it. The
 * Host's cut position goes to the Host's control only; the stage and the viewers learn whether the
 * Host has cut, never where.
 *
 * The room has no sockets and no real timers: time, scheduling, randomness and the event log are
 * injected, and it tells its listener whose snapshots must be sent. The socket layer (io.ts) does
 * the sending.
 */
import { generateCake, splitAt, type Cake } from '@duncederby/shared/half-baked/cake.ts'
import {
  ABSENT_DROP_MS,
  ADVANCE_COOLDOWN_MS,
  type ControlSnapshot,
  type CutView,
  type ErrorCode,
  type FinalView,
  type GameView,
  type LastResult,
  type Phase,
  type PlayerStatus,
  type Progress,
  type PublicGame,
  type PublicReveal,
  type PublicRound,
  type RevealView,
  type RoomMode,
  type RoundView,
  type Snapshot,
  type StageSnapshot,
} from '@duncederby/shared/protocol.ts'
import { deviation, type ScoredCut } from '@duncederby/shared/rules/cut.ts'
import {
  advanceGame,
  currentRound,
  newGame,
  type FinalResult,
  type GameState,
  type QualifyingResult,
  type RoundResult,
  type RoundSpec,
} from '@duncederby/shared/rules/game.ts'
import { ControlAuth } from './control-auth.ts'
import type { LogEvent } from './event-log.ts'

export interface RoomDeps {
  now(): number
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  schedule(fn: () => void, ms: number): () => void
  /** An unsigned 32-bit random number (seeds and ids). */
  random32(): number
  log(event: LogEvent): void
  roundMs: number
  graceMs: number
}

export interface RoomListener {
  /** Every snapshot may have changed. */
  all(): void
  /** These viewers' snapshots changed. */
  players(ids: readonly string[]): void
  /** The stage's and the control's snapshots changed (counts, connections). */
  public(): void
  /** A cut arrived: the live counter on the stage and the control. */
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
}

export interface RoomOptions {
  mode: RoomMode
  /** The control link's secret (see control-auth.ts). */
  controlSecret: string
  maxControlSessions?: number
}

interface StoredCut extends CutView {
  timeMs: number
}

interface OpenRound {
  played: number
  spec: RoundSpec
  cake: Cake
  openedAt: number
  deadline: number
  /** Viewer ids in the round (the Host always plays as well). */
  viewers: Set<string>
  cuts: Map<string, StoredCut>
  connectedAtOpen: Set<string>
  cancel: (() => void) | null
  closed: boolean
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
}

export type Outcome<T = Record<never, never>> = ({ ok: true } & T) | { ok: false; error: ErrorCode }

const hex = (n: number, digits: number): string => (n >>> 0).toString(16).padStart(8, '0').slice(-digits)

const RUNNING: ReadonlySet<Phase> = new Set(['round-open', 'round-closed', 'revealed', 'final-open', 'final-closed'])

interface Context {
  viewersJoined: number
  botsJoined: number
  lateViewers: number
  remaining: Set<string>
}

export class Room {
  readonly code: string
  readonly mode: RoomMode
  readonly host: Player
  readonly createdAt: number
  readonly control: ControlAuth
  phase: Phase = 'lobby'
  /** Last time anything happened in the room (a message, a connection); rooms expire on it. */
  lastActivity: number
  private readonly players = new Map<string, Player>()
  private readonly byToken = new Map<string, Player>()
  /** Device tokens that opened the controls: they cannot also join as viewers. */
  private readonly hostDevices = new Set<string>()
  private game: GameRecord | null = null
  private round: OpenRound | null = null
  private lastPhaseChange: number
  private readonly deps: RoomDeps
  listener: RoomListener | null = null

  constructor(code: string, deps: RoomDeps, options: RoomOptions) {
    this.code = code
    this.deps = deps
    this.mode = options.mode
    this.createdAt = deps.now()
    this.lastActivity = this.createdAt
    this.lastPhaseChange = this.createdAt
    this.control = new ControlAuth(options.controlSecret, deps.now, options.maxControlSessions)
    this.host = this.addPlayer('', 'host', false)
    deps.log({ type: 'room_created', room: code, mode: this.mode })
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
    const p: Player = { id, token, role, bot, connected: false, lastSeen: this.deps.now(), lastResult: null }
    this.players.set(id, p)
    if (token) this.byToken.set(token, p)
    return p
  }

  /** A device that opened the Host's controls. */
  registerHostDevice(token: string): void {
    this.hostDevices.add(token)
  }

  /** A viewer opens the join link. Returns the player (existing for a known device). */
  join(token: string, maxPlayers: number, options: { bot?: boolean } = {}): Outcome<{ player: Player }> {
    if (this.hostDevices.has(token)) return { ok: false, error: 'host-device' }
    const bot = options.bot === true
    if (bot && this.mode !== 'rehearsal') return { ok: false, error: 'measured-room' }
    const known = this.byToken.get(token)
    if (known) return { ok: true, player: known }
    if (this.players.size >= maxPlayers) return { ok: false, error: 'room-full' }
    const p = this.addPlayer(token, 'viewer', bot)
    const late = this.game !== null && this.phase !== 'lobby'
    this.touch()
    this.deps.log({ type: 'viewer_joined', room: this.code, player: p.id, late, bot, game: late ? (this.game?.id ?? null) : null })
    return { ok: true, player: p }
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
    this.listener?.public()
    // A disconnected player never keeps a round open.
    if (!connected && player.role === 'viewer') this.closeIfEveryoneCut()
  }

  /** Viewers who would play if a game started now: connected, or gone for less than ABSENT_DROP_MS. */
  eligibleViewers(): Player[] {
    const now = this.deps.now()
    return [...this.players.values()].filter((p) => p.role === 'viewer' && (p.connected || now - p.lastSeen < ABSENT_DROP_MS))
  }

  statusOf(p: Player, remaining?: ReadonlySet<string>): PlayerStatus {
    const g = this.game
    if (!g || this.phase === 'lobby') return 'waiting'
    if (!g.viewers.has(p.id)) return 'late'
    const shown = g.shown
    if (shown.challenger === p.id && (shown.phase === 'final' || shown.phase === 'finished')) return 'challenger'
    const stillIn = remaining ? remaining.has(p.id) : shown.remaining.includes(p.id)
    return stillIn ? 'playing' : 'out'
  }

  /* ---------- Host actions ---------- */

  start(): Outcome {
    if (this.phase !== 'lobby') return { ok: false, error: 'wrong-phase' }
    return this.beginGame(null)
  }

  /** Play again after `gameId`. A repeated press (the rematch already started) does nothing. */
  playAgain(gameId?: string): Outcome<{ already?: boolean }> {
    const g = this.game
    if (!g) return { ok: false, error: 'wrong-phase' }
    if (gameId !== undefined && g.rematchOf === gameId) return { ok: true, already: true }
    if (this.phase !== 'finished' || (gameId !== undefined && g.id !== gameId)) return { ok: false, error: 'wrong-phase' }
    return this.beginGame(g.id)
  }

  private beginGame(rematchOf: string | null): Outcome {
    const viewers = this.eligibleViewers()
    if (viewers.length === 0) return { ok: false, error: 'no-viewers' }
    const id = `g${hex(this.deps.random32(), 8)}`
    const seed = this.deps.random32()
    const state = newGame(
      seed,
      viewers.map((v) => v.id),
    )
    for (const p of this.players.values()) p.lastResult = null
    if (rematchOf) this.deps.log({ type: 'play_again', room: this.code, previousGame: rematchOf, game: id })
    const connected = viewers.filter((v) => v.connected).map((v) => v.id)
    const bots = viewers.filter((v) => v.bot).map((v) => v.id)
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
    }
    this.touch()
    this.deps.log({
      type: 'game_started',
      room: this.code,
      mode: this.mode,
      game: id,
      n: state.viewers.length,
      plan: [...state.plan],
      rematchOf,
      players: [...state.viewers],
      connected,
      bots,
      seed,
    })
    this.openRound()
    return { ok: true }
  }

  /** Reveals the closed round `played` of game `gameId`. Revealing it again does nothing. */
  reveal(gameId: string, played: number): Outcome<{ already?: boolean }> {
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
  next(gameId: string, played: number): Outcome<{ already?: boolean }> {
    const g = this.game
    const round = this.round
    if (!g || !round || g.id !== gameId) return { ok: false, error: 'wrong-phase' }
    if (round.played > played) return { ok: true, already: true }
    if (round.played < played || this.phase !== 'revealed') return { ok: false, error: 'wrong-phase' }
    if (this.deps.now() - this.lastPhaseChange < ADVANCE_COOLDOWN_MS) return { ok: false, error: 'too-soon' }
    this.openRound()
    return { ok: true }
  }

  /** The one action of the moment (tests and the simulation): reveal, or open the next round. */
  advance(): Outcome<{ already?: boolean }> {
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

  private openRound(): void {
    const g = this.game as GameRecord
    const spec = currentRound(g.state)
    const now = this.deps.now()
    const viewers = new Set(spec.viewers)
    const connectedAtOpen = new Set<string>()
    for (const id of viewers) if (this.players.get(id)?.connected) connectedAtOpen.add(id)
    const round: OpenRound = {
      played: g.state.played,
      spec,
      cake: generateCake(spec.cakeSeed),
      openedAt: now,
      deadline: now + this.deps.roundMs,
      viewers,
      cuts: new Map(),
      connectedAtOpen,
      cancel: null,
      closed: false,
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
      played: round.played,
      kind: spec.kind,
      number: spec.number,
      replay: spec.replay,
      cakeSeed: spec.cakeSeed,
      players: viewers.size,
      places: spec.places,
      connected: connectedAtOpen.size,
    })
    // A confirmation counts if it arrives within graceMs after the clock's zero; the round closes
    // one millisecond after that.
    round.cancel = this.deps.schedule(() => this.closeRound(), this.deps.roundMs + this.deps.graceMs + 1)
    this.listener?.all()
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

  /** A player's cut. Confirmed cuts are final: a second cut for the same round returns the first. */
  cut(playerId: string, played: number, position: number): Outcome<{ played: number; position: number }> {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed || (this.phase !== 'round-open' && this.phase !== 'final-open')) return { ok: false, error: 'wrong-phase' }
    if (played !== round.played) return { ok: false, error: 'wrong-round' }
    const isHost = playerId === this.host.id
    if (!isHost && !round.viewers.has(playerId)) return { ok: false, error: 'not-playing' }
    const existing = round.cuts.get(playerId)
    if (existing) return { ok: true, played, position: existing.position }
    const now = this.deps.now()
    if (now > round.deadline + this.deps.graceMs) return { ok: false, error: 'too-late' }
    if (!Number.isInteger(position) || position < 0 || position > round.cake.width) return { ok: false, error: 'invalid-cut' }
    const { left, right } = splitAt(round.cake, position)
    const stored: StoredCut = { position, left, right, timeMs: now - round.openedAt }
    round.cuts.set(playerId, stored)
    this.touch()
    const d = deviation(stored)
    this.deps.log({
      type: 'cut',
      room: this.code,
      game: g.id,
      played,
      kind: round.spec.kind,
      player: playerId,
      role: isHost ? 'host' : 'viewer',
      position,
      left,
      right,
      deviation: d,
      share: Math.round((d / (left + right)) * 1e6) / 1e6,
      timeMs: stored.timeMs,
    })
    if (!this.closeIfEveryoneCut()) {
      this.listener?.progress()
      if (isHost) this.listener?.public()
    }
    return { ok: true, played, position }
  }

  /**
   * A round ends early only when the Host and every enrolled player in it who is connected right
   * now have confirmed. Returns whether it closed.
   */
  private closeIfEveryoneCut(): boolean {
    const round = this.round
    if (!round || round.closed || !round.cuts.has(this.host.id)) return false
    for (const id of round.viewers) if (!round.cuts.has(id) && this.players.get(id)?.connected) return false
    this.closeRound()
    return true
  }

  /** The deadline passed, or everybody connected cut. Computes the result; nothing is shown until the Host reveals it. */
  closeRound(): void {
    const round = this.round
    const g = this.game
    if (!round || !g || round.closed) return
    round.closed = true
    round.cancel?.()
    round.cancel = null
    const now = this.deps.now()
    const scored = (id: string): ScoredCut | null => {
      const c = round.cuts.get(id)
      return c ? { left: c.left, right: c.right } : null
    }
    const viewers: Record<string, ScoredCut | null> = {}
    for (const id of round.viewers) viewers[id] = scored(id)
    const { state, result } = advanceGame(g.state, { host: scored(this.host.id), viewers })
    g.state = state
    g.result = result
    let viewerCuts = 0
    let connectedOrCut = 0
    for (const id of round.viewers) {
      const cut = round.cuts.has(id)
      if (cut) viewerCuts++
      if (cut || round.connectedAtOpen.has(id)) connectedOrCut++
    }
    this.deps.log({
      type: 'round_closed',
      room: this.code,
      game: g.id,
      played: round.played,
      kind: round.spec.kind,
      number: round.spec.number,
      players: round.viewers.size,
      connectedAtOpen: round.connectedAtOpen.size,
      connectedOrCut,
      // Who could have cut: the statistics leave out absent viewers.
      connectedIds: [...round.viewers].filter((id) => round.cuts.has(id) || round.connectedAtOpen.has(id)),
      cuts: viewerCuts,
      missed: round.viewers.size - viewerCuts,
      hostCut: round.cuts.has(this.host.id),
      early: now < round.deadline + this.deps.graceMs,
      durationMs: now - round.openedAt,
    })
    if (result.kind === 'qualifying') this.logQualifying(result, round)
    else this.logFinal(result)
    this.setPhase(result.kind === 'final' ? 'final-closed' : 'round-closed')
    this.listener?.all()
  }

  private logQualifying(r: QualifyingResult, round: OpenRound): void {
    const g = this.game as GameRecord
    const base = { room: this.code, game: g.id, played: round.played }
    if (r.replay) {
      this.deps.log({ type: 'nobody_cut', ...base, number: r.number })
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
      this.deps.log({
        type: 'privilege_save',
        ...base,
        hostMissed: r.hostCut === null,
        hostDeviation: r.hostCut ? deviation(r.hostCut) : null,
        lastAdvancingDeviation: r.lastAdvancing ? deviation(r.lastAdvancing) : null,
        saves: r.hostSaves,
      })
    }
    this.deps.log({ type: 'eliminated', ...base, players: r.eliminated, missed: r.missed, advancing: r.advancing.length, challenger: r.challenger })
  }

  private logFinal(r: FinalResult): void {
    const g = this.game as GameRecord
    this.deps.log({
      type: 'final_result',
      room: this.code,
      game: g.id,
      challenger: r.challenger,
      winner: r.winner,
      reason: r.reason,
      capOn: r.capOn,
      hostDeviation: r.hostCut ? deviation(r.hostCut) : null,
      challengerDeviation: r.challengerCut ? deviation(r.challengerCut) : null,
      hostSaves: r.hostSaves,
    })
  }

  /** The reveal: the shown state catches up with the rules engine. */
  private showResult(): void {
    const g = this.game as GameRecord
    const round = this.round as OpenRound
    const result = g.result as RoundResult
    const now = this.deps.now()
    const cutView = (id: string): CutView | null => {
      const c = round.cuts.get(id)
      return c ? { position: c.position, left: c.left, right: c.right } : null
    }
    if (result.kind === 'qualifying') {
      const advancing = new Set(result.advancing)
      for (const r of result.results) {
        const p = this.players.get(r.id)
        if (p) p.lastResult = { kind: 'qualifying', number: result.number, cut: cutView(r.id), advanced: r.advanced }
      }
      this.host.lastResult = { kind: 'qualifying', number: result.number, cut: cutView(this.host.id), advanced: true }
      const drawCandidates = new Set(result.tie?.draw?.candidates ?? [])
      const drawWinners = new Set(result.tie?.draw?.winners ?? [])
      for (const r of result.results) {
        g.you.set(r.id, {
          cut: cutView(r.id),
          rank: r.rank,
          advanced: advancing.has(r.id),
          drawn: drawCandidates.has(r.id) ? (drawWinners.has(r.id) ? 'won' : 'lost') : null,
        })
      }
      for (const id of result.eliminated) g.eliminatedAt.set(id, now)
    } else {
      const hostCut = cutView(this.host.id)
      const chCut = cutView(result.challenger)
      const number = g.state.plan.length
      this.host.lastResult = { kind: 'final', number, cut: hostCut, advanced: result.winner !== 'challenger' }
      const ch = this.players.get(result.challenger)
      if (ch) ch.lastResult = { kind: 'final', number, cut: chCut, advanced: result.winner !== 'host' }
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
    return { viewersJoined, botsJoined, lateViewers, remaining: new Set(g?.shown.remaining ?? []) }
  }

  private buildSnapshot(p: Player, ctx: Context): Snapshot {
    const g = this.game
    return {
      room: this.code,
      phase: this.phase,
      you: { id: p.id, status: this.statusOf(p, ctx.remaining), lastResult: p.lastResult },
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      game: g && this.phase !== 'lobby' ? this.gameView(g, p) : null,
    }
  }

  private gameView(g: GameRecord, p: Player): GameView {
    const round = this.publicRound()
    return {
      id: g.id,
      n: g.state.viewers.length,
      bots: g.bots,
      plan: [...g.state.plan],
      remaining: g.shown.remaining.length,
      hostSaves: g.shown.hostSaves,
      round: round ? this.roundView(round, p) : null,
      reveal: this.phase === 'revealed' ? this.revealView(g, p) : null,
      final: this.phase === 'finished' ? this.finalView(g) : null,
      rematch: g.rematchOf !== null,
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
      cakeSeed: round.spec.cakeSeed,
      durationMs: this.deps.roundMs,
      endsInMs: open ? Math.max(0, round.deadline - this.deps.now()) : 0,
      open,
      cutCount: round.cuts.size,
      playerCount: round.viewers.size + 1,
      hostCut: round.cuts.has(this.host.id),
    }
  }

  private roundView(base: PublicRound, p: Player): RoundView {
    const round = this.round as OpenRound
    const yours = round.cuts.get(p.id)
    return { ...base, youPlay: round.viewers.has(p.id), yourCut: yours ? { position: yours.position } : null }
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
      const cutView = (id: string): CutView | null => {
        const c = round.cuts.get(id)
        return c ? { position: c.position, left: c.left, right: c.right } : null
      }
      const spread = new Array<number>(round.cake.width + 1).fill(0)
      const viewerCuts: Array<{ position: number; advanced: boolean }> = []
      const advancing = new Set(result.advancing)
      for (const id of round.viewers) {
        const c = round.cuts.get(id)
        if (!c) continue
        spread[c.position] = (spread[c.position] as number) + 1
        viewerCuts.push({ position: c.position, advanced: advancing.has(id) })
      }
      const ranked = result.results.filter((r) => r.cut)
      const deciding = result.next === 'final' && !result.replay
      g.revealCache = {
        played: round.played,
        number: result.number,
        cakeSeed: result.cakeSeed,
        replay: result.replay,
        places: result.places,
        players: round.viewers.size,
        cutCount: ranked.length,
        missedCount: result.missed.length,
        advancing: result.advancing.length,
        eliminated: result.eliminated.length,
        host: cutView(this.host.id),
        hostSaved: result.hostSaved,
        hostSaves: result.hostSaves,
        lastAdvancing: result.advancing.length ? cutView(result.advancing[result.advancing.length - 1] as string) : null,
        best: ranked.length ? cutView((ranked[0] as { id: string }).id) : null,
        lines: deciding || viewerCuts.length <= 8 ? viewerCuts.sort((a, b) => a.position - b.position) : null,
        spread,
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
      const cutView = (id: string): CutView | null => {
        const c = round.cuts.get(id)
        return c ? { position: c.position, left: c.left, right: c.right } : null
      }
      g.finalCache = {
        played: round.played,
        cakeSeed: result.cakeSeed,
        host: cutView(this.host.id),
        challenger: cutView(result.challenger),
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
        reveal: this.publicReveal(g),
        final: this.finalView(g),
        revealAgeMs: g.revealedAt === null ? null : this.deps.now() - g.revealedAt,
      }
    }
    return {
      room: this.code,
      mode: this.mode,
      phase: this.phase,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
      lateViewers: ctx.lateViewers,
      game,
    }
  }

  /** The Host's control: the stage's view plus the Host's own cut. */
  controlSnapshot(controllers: number): ControlSnapshot {
    const round = this.round
    const mine = round && this.game ? round.cuts.get(this.host.id) : undefined
    return {
      ...this.stageSnapshot(),
      yourCut: mine && round ? { played: round.played, position: mine.position } : null,
      controllers,
    }
  }

  /** The live counter for the stage and the control during a round. */
  progress(): Progress {
    const r = this.round
    const ctx = this.context()
    return {
      played: r?.played ?? -1,
      cutCount: r?.cuts.size ?? 0,
      playerCount: r ? r.viewers.size + 1 : 0,
      hostCut: r ? r.cuts.has(this.host.id) : false,
      viewersJoined: ctx.viewersJoined,
      botsJoined: ctx.botsJoined,
    }
  }

  /** Stops the round timer (the room is being removed). */
  dispose(): void {
    this.round?.cancel?.()
  }
}
