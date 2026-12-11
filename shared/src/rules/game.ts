/**
 * The game state and the one function that moves it forward: advanceGame(state, cuts).
 *
 * Pure: no network, no timers, no Math.random. Every random choice (the cake seeds, the draws)
 * comes from the game's seed, so a game can be replayed exactly from its seed and its cuts.
 *
 * Rules (the build prompt and its additions):
 * - The viewers who joined before the start play. Every round all remaining players (and the Host)
 *   get the same cake from the same seed.
 * - Planned places per qualifying round come from qualifyingPlaces(N). A round never has more
 *   places than viewers remaining.
 * - Only confirmed cuts can advance; a missed cut never fills a place. If more viewers confirmed
 *   than there are places, they are ranked (rankRound). If at least one but not more than the
 *   places confirmed, all of them advance and nobody is drawn. Viewers who missed are out.
 * - If no viewer confirmed (or fewer than the round's game needs), nobody advances and nobody is out:
 *   the round is replayed on a new task.
 * - If exactly one viewer remains after a round, the remaining qualifying rounds are skipped and
 *   that viewer is the Challenger.
 * - The Host is never eliminated before the final; saved by streamer privilege when strictly worse
 *   than the last advancing viewer, or missing. The Host's own miss changes nothing else.
 * - The final: decideFinal.
 */
import { createRng, hashSeed, type Rng } from '../profile/rng.ts'
import type { Entry } from './entry.ts'
import { decideFinal, type FinalOutcome } from './final.ts'
import { placesForRound, qualifyingPlaces } from './places.ts'
import { hostSaved } from './privilege.ts'
import { rankRound, type TieInfo } from './ranking.ts'

export type GamePhase = 'qualifying' | 'final' | 'finished'

export interface GameState {
  /** Seed for every cake and every draw in this game. */
  readonly seed: number
  /** The viewers who play (joined before the start), in join order. */
  readonly viewers: readonly string[]
  /** Planned places per qualifying round. */
  readonly plan: readonly number[]
  /** Index into `plan` of the next qualifying round; plan.length once the final is reached. */
  readonly stage: number
  /** Rounds played so far, replays included. Numbers the cakes. */
  readonly played: number
  /** The next round replays the last one, because nobody cut in it. */
  readonly replay: boolean
  /** Viewers still in, best of the last round first. */
  readonly remaining: readonly string[]
  /** Each viewer's cuts in the completed qualifying rounds they played (null = missed). Replays are not recorded. */
  readonly history: Readonly<Record<string, readonly (Entry | null)[]>>
  /** How many times the Host was saved by streamer privilege. */
  readonly hostSaves: number
  readonly phase: GamePhase
  /** The last viewer, once the final is reached. */
  readonly challenger: string | null
  readonly final: FinalResult | null
}

/** The round that is about to be played. */
export interface RoundSpec {
  kind: 'qualifying' | 'final'
  /** 1-based qualifying round number (stage + 1); for the final, the number of qualifying stages. */
  number: number
  /** True when this is a replay of a round in which nobody cut. */
  replay: boolean
  /** The viewers who cut in this round. */
  viewers: readonly string[]
  /** Places in this round (qualifying only). */
  places: number
  /** Seed of this round's cake. */
  seed: number
  /** True when this qualifying round is the last planned one (its single winner meets the Host). */
  lastPlanned: boolean
}

/** What the server collected when a round closed. A viewer with no entry (or null) missed. */
export interface RoundEntries {
  host: Entry | null
  viewers: Readonly<Record<string, Entry | null | undefined>>
}

export interface ViewerResult {
  id: string
  entry: Entry | null
  /** 1-based rank among the viewers who cut, after tie-breaks; null if missed. */
  rank: number | null
  advanced: boolean
}

export interface QualifyingResult {
  kind: 'qualifying'
  number: number
  /** This round was itself a replay of a round in which nobody cut. */
  wasReplay: boolean
  places: number
  seed: number
  /** Nobody confirmed: the round is replayed on a new cake. */
  replay: boolean
  /** Viewers who cut, best first; then the ones who missed. */
  results: ViewerResult[]
  advancing: string[]
  eliminated: string[]
  missed: string[]
  tie: TieInfo | null
  hostEntry: Entry | null
  /** The cut of the last (worst) advancing viewer, or null if nobody advanced. */
  lastAdvancing: Entry | null
  hostSaved: boolean
  hostSaves: number
  /** What comes next. */
  next: 'qualifying' | 'final'
  /** Set when this round decided the Challenger. */
  challenger: string | null
}

export interface FinalResult extends FinalOutcome {
  kind: 'final'
  seed: number
  challenger: string
  hostEntry: Entry | null
  challengerEntry: Entry | null
  hostSaves: number
}

export type RoundResult = QualifyingResult | FinalResult

export function taskSeedFor(gameSeed: number, played: number): number {
  return hashSeed(`${gameSeed}|cake|${played}`)
}

export function drawRngFor(gameSeed: number, played: number): Rng {
  return createRng(hashSeed(`${gameSeed}|draw|${played}`))
}

export function newGame(seed: number, viewers: readonly string[]): GameState {
  if (viewers.length < 1) throw new RangeError('A game needs at least one viewer')
  if (new Set(viewers).size !== viewers.length) throw new Error('Viewer ids must be unique')
  const plan = qualifyingPlaces(viewers.length)
  const history: Record<string, (Entry | null)[]> = {}
  for (const id of viewers) history[id] = []
  const direct = plan.length === 0
  return {
    seed: seed >>> 0,
    viewers: [...viewers],
    plan,
    stage: 0,
    played: 0,
    replay: false,
    remaining: [...viewers],
    history,
    hostSaves: 0,
    phase: direct ? 'final' : 'qualifying',
    challenger: direct ? (viewers[0] as string) : null,
    final: null,
  }
}

export function currentRound(state: GameState): RoundSpec {
  if (state.phase === 'finished') throw new Error('The game is finished')
  const seed = taskSeedFor(state.seed, state.played)
  if (state.phase === 'final') {
    return {
      kind: 'final',
      number: state.plan.length,
      replay: false,
      viewers: [state.challenger as string],
      places: 1,
      seed,
      lastPlanned: false,
    }
  }
  const planned = state.plan[state.stage] as number
  return {
    kind: 'qualifying',
    number: state.stage + 1,
    replay: state.replay,
    viewers: state.remaining,
    places: placesForRound(planned, state.remaining.length),
    seed,
    lastPlanned: state.stage === state.plan.length - 1,
  }
}

export function advanceGame(state: GameState, cuts: RoundEntries, options: { minEntries?: number } = {}): { state: GameState; result: RoundResult } {
  if (state.phase === 'finished') throw new Error('The game is finished')
  const spec = currentRound(state)
  if (spec.kind === 'final') {
    const challenger = state.challenger as string
    const challengerEntry = cuts.viewers[challenger] ?? null
    const outcome = decideFinal(cuts.host, challengerEntry, state.hostSaves)
    const result: FinalResult = {
      kind: 'final',
      ...outcome,
      seed: spec.seed,
      challenger,
      hostEntry: cuts.host,
      challengerEntry,
      hostSaves: state.hostSaves,
    }
    return { state: { ...state, played: state.played + 1, phase: 'finished', final: result }, result }
  }

  const players = state.remaining
  const confirmed = players.filter((id) => !!cuts.viewers[id])
  const missed = players.filter((id) => !cuts.viewers[id])

  if (confirmed.length === 0 || confirmed.length < (options.minEntries ?? 1)) {
    const result: QualifyingResult = {
      kind: 'qualifying',
      number: spec.number,
      wasReplay: spec.replay,
      places: spec.places,
      seed: spec.seed,
      replay: true,
      results: players.map((id) => ({ id, entry: null, rank: null, advanced: false })),
      advancing: [],
      eliminated: [],
      missed: [...missed],
      tie: null,
      hostEntry: cuts.host,
      lastAdvancing: null,
      hostSaved: false,
      hostSaves: state.hostSaves,
      next: 'qualifying',
      challenger: null,
    }
    return { state: { ...state, played: state.played + 1, replay: true }, result }
  }

  const contenders = confirmed.map((id) => ({ id, cut: cuts.viewers[id] as Entry, history: state.history[id] ?? [] }))
  const ranking = rankRound(contenders, spec.places, drawRngFor(state.seed, state.played))
  const cutOf = (id: string): Entry => cuts.viewers[id] as Entry
  const lastAdvancing = ranking.advancing.length ? cutOf(ranking.advancing[ranking.advancing.length - 1] as string) : null
  const saved = hostSaved(cuts.host, lastAdvancing)
  const hostSaves = state.hostSaves + (saved ? 1 : 0)
  const advancing = new Set(ranking.advancing)
  const results: ViewerResult[] = [
    ...ranking.order.map((id, i) => ({ id, entry: cutOf(id), rank: i + 1, advanced: advancing.has(id) })),
    ...missed.map((id) => ({ id, entry: null, rank: null, advanced: false })),
  ]
  const history: Record<string, readonly (Entry | null)[]> = { ...state.history }
  for (const id of players) history[id] = [...(state.history[id] ?? []), cuts.viewers[id] ?? null]

  const remaining = ranking.advancing
  const stage = state.stage + 1
  const toFinal = remaining.length === 1 || stage >= state.plan.length
  if (toFinal && remaining.length !== 1) throw new Error(`Reached the final with ${remaining.length} viewers`)
  const result: QualifyingResult = {
    kind: 'qualifying',
    number: spec.number,
    wasReplay: spec.replay,
    places: spec.places,
    seed: spec.seed,
    replay: false,
    results,
    advancing: [...ranking.advancing],
    eliminated: [...ranking.eliminated, ...missed],
    missed: [...missed],
    tie: ranking.tie,
    hostEntry: cuts.host,
    lastAdvancing,
    hostSaved: saved,
    hostSaves,
    next: toFinal ? 'final' : 'qualifying',
    challenger: toFinal ? (remaining[0] as string) : null,
  }
  const next: GameState = {
    ...state,
    played: state.played + 1,
    replay: false,
    stage: toFinal ? state.plan.length : stage,
    remaining,
    history,
    hostSaves,
    phase: toFinal ? 'final' : 'qualifying',
    challenger: toFinal ? (remaining[0] as string) : null,
  }
  return { state: next, result }
}

/** Viewers in the game who are out (eliminated in a qualifying round). */
export function eliminatedViewers(state: GameState): string[] {
  const inGame = new Set(state.remaining)
  return state.viewers.filter((id) => !inGame.has(id))
}
