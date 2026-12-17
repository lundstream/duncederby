/**
 * The game contract: what a mini-game is to the foundation.
 *
 * A mini-game is one folder, `games/<id>/`, with separate entry points:
 * - `server.ts` default-exports `defineGame({...})` (this file's `GameServer`): the task from a
 *   seed, the participant's actions, the locked submission, the resolution into outcomes, and what
 *   each role may see. Answer keys and scoring live here and never reach the browser bundle.
 * - `client.ts` default-exports the screens (see client/src/kit/contract.ts).
 * - `bot.ts` default-exports the bot (`GameBot` below): it sees only what a player sees.
 * - `game.ts` holds the facts, imported by all three.
 *
 * The foundation finds the folders by itself (the server reads the directory, the browser build
 * globs it), so adding a game never changes the foundation, and the foundation never names a game.
 * Games never import each other. See docs/adding-a-game.md.
 *
 * The format (Elimination or Points), not the game, decides advancement or points from the
 * outcomes a game resolves. A game decides and documents anything timing-sensitive itself.
 */

export type Mode = 'solo' | 'room'
export type FormatId = 'elimination' | 'points'

export const MODES: readonly Mode[] = ['solo', 'room']
export const FORMATS: readonly FormatId[] = ['elimination', 'points']

export interface GameFacts {
  /** Lower case letters, digits and dashes; the same as the folder name. */
  id: string
  title: string
  /** One line: what to do. */
  instruction: string
  modes: readonly Mode[]
  /** Room formats the game allows. */
  formats: readonly FormatId[]
  /** The smallest number of valid entries a room round needs to produce a result. */
  minEntries: number
  /** Length of a room round in milliseconds, as shown on every clock. */
  roundMs: number
  /**
   * Whether the screens show the round's countdown (the TV's seconds, the phone's bar, the controls' seconds).
   * Default true. A game whose task has its own timing (a roll that ends before the clock does) may say false;
   * the round's clock runs on the server exactly the same either way, and the phone still stops at its zero.
   */
  countdown?: boolean
}

/** Whether a game's round shows its countdown: yes unless the game says no. */
export function showsCountdown(facts: Pick<GameFacts, 'countdown'> | null | undefined): boolean {
  return facts?.countdown !== false
}

/** An exact fraction; used for comparisons across rounds, so it is never rounded. */
export interface Fraction {
  num: number
  den: number
}

/**
 * A valid entry's outcome in one round. `rank`: lower is better, equal ranks are a tie (it need not
 * be dense: a deviation in pixels will do). `measure`: lower is better and comparable
 * across rounds of different sizes (the Elimination format breaks a tie at the line with the
 * average over earlier rounds); null when the game has none.
 */
export interface Entry {
  readonly rank: number
  readonly measure: Fraction | null
}

/** A participant's outcome: an entry, or null for "No entry". */
export type Outcome = Entry | null

/** Thrown by a game to refuse an input; the participant is told `message`. */
export class PlayerError extends Error {
  override name = 'PlayerError'
}

/** One step of a game's solo list. */
export interface SoloStep {
  /** The task's seed: the same seed always gives the same task. */
  seed: number
  /** A practice step: finishing it opens the next step at once instead of the next day. */
  practice?: boolean
  /** Shown on the step list, e.g. "Practice" or "Cake 3". */
  label: string
}

/** What the reveal tells the game about the round, for its public aggregate. */
export interface RevealContext {
  /** Participants who advanced (Elimination) or scored (Points), if the format marks any. */
  marked: ReadonlySet<string>
  /** The Stream Host's id (shown apart from the room on the stage), or null. */
  host: string | null
}

/** Where a participant plays: in a room (with a clock) or alone (no clock, the solo flow). */
export interface PlayContext {
  solo: boolean
}

/** A change a game makes to every participant at a moment of the round. */
export interface Checkpoint<Task, State> {
  /** Milliseconds after the round opens (scaled with the round when ROUND_MS overrides it). */
  atMs: number
  apply(task: Task, state: State): State
}

export interface GameServer<Task = unknown, Sub = unknown, State = unknown> {
  facts: GameFacts
  /** Solo steps in order; required when `facts.modes` has 'solo'. */
  steps?: readonly SoloStep[]
  /** The task for a seed. The same seed always gives the same task, cards and pictures in the same order. */
  task(seed: number): Task
  /** What every role may see of the task while the round is open. Never an answer. */
  publicTask(task: Task): unknown
  /** A participant's private state at the start of the round (games with actions); null when absent. */
  start?(task: Task, ctx: PlayContext): State
  /**
   * One action before (or, in solo, after) the final submission. It may answer privately: `reply`
   * goes to that participant only. Throw PlayerError to refuse. `log` is plain fields for the event log.
   */
  act?(task: Task, state: State, action: unknown, ctx: PlayContext): { state: State; reply?: unknown; log?: Record<string, unknown> }
  /** What the participant sees of their own state; sent to them only. */
  privateView?(task: Task, state: State, ctx: PlayContext): unknown
  /** One public word about a participant's progress for the stage ("investigating", "called"); never a secret. */
  progress?(task: Task, state: State): string
  /** Moments in a room round at which the game changes every participant's state. */
  checkpoints?: ReadonlyArray<Checkpoint<Task, State>>
  /** Checks a participant's final submission (made from the input and their state); throw PlayerError to refuse. Returns what is stored. */
  submission(task: Task, input: unknown, state: State, ctx: PlayContext): Sub
  /** The participant's state once their submission is locked (solo: a game may move on to a question after the lock). */
  afterLock?(task: Task, state: State, sub: Sub, ctx: PlayContext): State
  /** Solo: whether the finished step's result may be shown yet (a game may ask a question first); default yes. */
  resultReady?(task: Task, state: State): boolean
  /** At the close, the entry of a participant who did not lock: a submission from their state, or null for "No entry". */
  closeEntry?(task: Task, state: State): Sub | null
  /**
   * Resolves the round: every participant id gets an outcome; null submissions are "No entry".
   * Ties are equal ranks. Whether this needs an answer key or the other submissions is the game's business.
   */
  resolve(task: Task, subs: ReadonlyMap<string, Sub | null>): Map<string, Outcome>
  /** What the owner sees of their own locked submission while the round is open: never its outcome. */
  lockedView(task: Task, sub: Sub): unknown
  /** The public view of one locked submission at the reveal, outcome included; `all` is every submission of the round (games whose entry depends on the others). */
  entryView(task: Task, sub: Sub, all: ReadonlyMap<string, Sub | null>): unknown
  /** The public picture of the whole round at the reveal (everything the reveal shows besides the entries). */
  show(task: Task, subs: ReadonlyMap<string, Sub | null>, outcomes: ReadonlyMap<string, Outcome>, ctx: RevealContext): unknown
  /** Plain fields for the event log about one entry (never free text). */
  logEntry?(task: Task, sub: Sub): Record<string, unknown>
}

export function defineGame<Task, Sub, State = unknown>(def: GameServer<Task, Sub, State>): GameServer<Task, Sub, State> {
  return def
}

/** What a bot sees and may do in one round: the same as a player. */
export interface BotRound {
  /** The game's public task view (`publicTask`). */
  task: unknown
  /** The seed of the bot's own choices: the same seed, the same choices. */
  seed: number
  /** 0 (poor) to 1 (near perfect). */
  skill: number
  /** The bot's own private view (`privateView`), as its phone would have it now. */
  view(): unknown
  /** Sends one action, like the phone; resolves with the private reply (or throws when refused). */
  act(action: unknown): Promise<unknown>
}

export interface GameBot {
  /**
   * Plays the round through legal actions, using only what a player sees, and resolves with the final
   * submission's input to lock, or null to make no entry. Its choices depend only on the seed, the
   * skill and the answers it gets, so the same round gives the same choices.
   */
  play(round: BotRound): Promise<unknown | null>
  /** A few words about an entry view at the reveal, for the rehearsal log ("48/52"). */
  describe?(entry: unknown): string
}

const ID_RE = /^[a-z][a-z0-9-]{1,40}$/

/** Problems with a game's facts and server part, as sentences; empty when it is complete. */
export function gameProblems(def: Partial<GameServer> | undefined, folder: string): string[] {
  const where = `games/${folder}`
  if (!def || typeof def !== 'object') return [`${where}/server.ts must default-export defineGame({...})`]
  const p: string[] = []
  const f = def.facts
  if (!f || typeof f !== 'object') return [`${where}: facts are missing`]
  if (!f.id || !ID_RE.test(f.id)) p.push(`${where}: id must be lower case letters, digits and dashes`)
  else if (f.id !== folder) p.push(`${where}: id "${f.id}" must equal the folder name`)
  for (const k of ['title', 'instruction'] as const) if (typeof f[k] !== 'string' || !f[k]) p.push(`${where}: ${k} is missing`)
  if (!Array.isArray(f.modes) || f.modes.length === 0 || f.modes.some((m) => !MODES.includes(m))) p.push(`${where}: modes must list 'solo' and/or 'room'`)
  if (!Array.isArray(f.formats) || f.formats.some((m) => !FORMATS.includes(m))) p.push(`${where}: formats must list 'elimination' and/or 'points'`)
  if (f.modes?.includes('room') && !f.formats?.length) p.push(`${where}: a room game needs at least one format`)
  if (!Number.isInteger(f.minEntries) || f.minEntries < 1) p.push(`${where}: minEntries must be a whole number >= 1`)
  if (!Number.isInteger(f.roundMs) || f.roundMs < 1000) p.push(`${where}: roundMs must be a whole number >= 1000`)
  if (f.countdown !== undefined && typeof f.countdown !== 'boolean') p.push(`${where}: countdown must be true or false`)
  for (const k of ['task', 'publicTask', 'submission', 'resolve', 'lockedView', 'entryView', 'show'] as const) {
    if (typeof def[k] !== 'function') p.push(`${where}: ${k} is missing`)
  }
  if (f.modes?.includes('solo')) {
    if (!Array.isArray(def.steps) || def.steps.length === 0) p.push(`${where}: a solo game needs steps`)
    else
      def.steps.forEach((s, i) => {
        if (!Number.isInteger(s.seed) || typeof s.label !== 'string' || !s.label) p.push(`${where}: step ${i + 1} needs a whole-number seed and a label`)
      })
  }
  return p
}
