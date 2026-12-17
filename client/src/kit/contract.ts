/**
 * The browser half of the game contract: `games/<id>/client.ts` default-exports a `GameClient`.
 * The foundation's pages (phone, stage, control, solo) load it lazily by the game id the server
 * names (kit/games.ts) and hand it what it may draw; they never name a game.
 *
 * Four screens:
 * - phone input (`mountInput`): mounted while a round the participant plays is open, on the phone,
 *   on the Host's control pad, and in solo play;
 * - phone result (`phonePicture`): the game's picture under the foundation's headline, of the task
 *   while watching and of the outcome after the reveal;
 * - the stage during play and the stage reveal (`stagePicture`, and `stageOverlay` for anything
 *   drawn at device resolution), inside the area the format leaves for the game.
 *
 * Everything a game draws uses the profile: palette roles, Jersey 10, whole virtual pixels.
 */
import type { GameFacts } from '@duncederby/shared/game/contract.ts'
import type { ColorName, Palette } from '@duncederby/shared/profile/palettes.ts'
import type { RoundProgress, StandingRow } from '@duncederby/shared/protocol.ts'
import type { Pen } from '../common/stage-draw.ts'
import type { ScaleChoice } from '../profile/pixel-stage.ts'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type LockState = 'none' | 'sending' | 'locked' | 'failed'

/** What the foundation gives a game's input. */
export interface InputContext {
  /** Where the input is: the whole phone, the pad on the Host's control page, or a solo page. */
  surface: 'phone' | 'pad' | 'solo'
  /** The game's public view of the task. */
  task: unknown
  /** The participant's locked submission (the game's `lockedView`) once the server has it. */
  locked(): unknown | null
  lockState(): LockState
  /** Milliseconds left on the participant's own clock, or null when there is no clock (solo). */
  timeLeft(): number | null
  durationMs: number
  /** The round is revealed on a TV (a room in the Points format): the input may tell the player to look there. False in Stream and solo. */
  tv: boolean
  /** The round just reached this phone: the start cue is showing. */
  cue(): boolean
  /** The format's one line about the round ("Round 2: 4 advance", "Final: you vs the Host"). */
  intro: string
  /** Lines the foundation needs shown (a lost connection). */
  notes(): string[]
  /** The participant's own private view of their state (the game's `privateView`), the latest one. */
  mine(): unknown | null
  /** Moments of the round at which the game changes everyone's state, in ms after the opening (empty in solo). */
  checkpointsMs: number[]
  /**
   * Sends one action (games with actions); resolves with the game's private reply, or rejects with
   * the reason it was refused. The private view updates with the next snapshot (or, in solo, at once).
   */
  act(action: unknown): Promise<unknown>
  /** Locks the final submission: the foundation sends it, resends it and waits for the acknowledgement. */
  lock(submission: unknown): void
  /** Tells screen readers what the screen says now (the page's live region). */
  say(text: string): void
}

export interface InputHandle {
  /** Something in the context changed (a snapshot, the clock): redraw. */
  update(): void
  destroy(): void
}

/** An entry marked on the game's picture of a round: the Host, the Challenger, the last in, you. */
export interface Mark {
  entry: unknown
  color: Extract<ColorName, 'primary' | 'secondary' | 'success'>
  /** Shown next to the mark when it must be told apart from another one; null for none. */
  label: string | null
  /** Starts this many pixels higher than the others (the Host's line). */
  raise?: number
}

/** What the game draws of a round. */
export interface RoundPicture {
  task: unknown
  /** The game's `show` (at a reveal and in solo results), or null while the round is played. */
  show: unknown | null
  marks: Mark[]
  /** Every viewer's entry, the advancing ones marked, when the format shows them all. */
  others: Array<{ entry: unknown; advanced: boolean }> | null
  /** Drawing at device resolution stops above this row (the privilege stamp), or null. */
  stopAt: number | null
  /** The participant's own locked submission while watching (the game's `lockedView`), or null. */
  locked: unknown | null
  /** Draw the game's picture of the whole room (for example where every cut landed) when the entries are not shown one by one. */
  crowd?: boolean
  /** Draw the game's own feedback too (solo: for example the best possible answer). */
  feedback?: boolean
  /** How long the reveal has been showing (ms), for games that reveal in steps; 0 while playing. */
  ageMs?: number
  /** Each participant's public progress (games that have one), while the round is played. */
  progress?: RoundProgress | null
  /** A short label for the winning entry under the picture ("Challenger"), or null. */
  winnerLabel: string | null
}

/** Words a format uses about the game's entries. */
export interface GameWords {
  /** Headline when a round is replayed for lack of entries: "Nobody cut · new cake". */
  replay: string
  /** The same, short: "New cake". */
  replayShort: string
  /** "cuts" ("Cuts are in", "the cuts are in"). */
  entries: string
  /** "cut" ("3 / 8 cut", "Spectating · You play next game"). */
  entered: string
  /** The Host's state while the round is open: "Cutting". */
  playing: string
  /** The Host's state once locked: "Cut locked". */
  locked: string
  /** No entry at the close: "No cut". */
  none: string
  /** Why the final went to the better entry: "Closer to 50/50". */
  closer: string
  /** "Your cut is in." */
  yoursIn: string
  /** "Your last cut" (followed by ": " and the entry). */
  yourLast: string
  /** "You missed the cut." */
  missed: string
  /** The Host without an entry, two words for two lines on the stage: "Missed the cut". */
  missedShort: string
}

/** What the foundation gives a game's own solo result screen. */
export interface ResultContext {
  /** The finished step: the public task, the player's private view, the entry and the game's picture. */
  view: { task: unknown; mine: unknown | null; finished: boolean; result: { entry: unknown; show: unknown } | null; label: string; practice: boolean }
  /** The step was locked on this page just now (play the reveal), not opened again later. */
  fresh: boolean
  /** Sends one more action (games that ask something after the submission); resolves with the new view. */
  act(action: unknown): Promise<ResultContext['view']>
  /** Tells screen readers what the screen says now. */
  say(text: string): void
}

/* ---------- The painted Party studio (optional; client/src/studio/) ---------- */

/**
 * The board of the painted studio, in device pixels: where a game draws its picture of a round on
 * the Party TV. `cell` is the stage's whole-number scale in device pixels (the size of one virtual
 * pixel on today's pixel stage), so a game that draws a grid at `cell` per unit is exactly as large
 * as on the pixel stage. `unit` is device pixels per design unit (1920 x 1080 design space).
 */
export interface StudioBoard extends Rect {
  cell: number
  unit: number
  /** The board's right column, under the round indicator: the foundation writes the clock there while a round is played; the game's names and points go there at a reveal. */
  aside: Rect
  /** The stage floor under the board, for one or two short lines at a reveal. */
  caption: Rect
}

/** What a game may read of a released Points round on the TV: public data only. */
export interface StudioReveal {
  task: unknown
  show: unknown
  /** The released rows: label (with duplicate numbers), the entry view, place and points. */
  rows: ReadonlyArray<{ label: string; entry: unknown | null; place: number | null; points: string }>
  /**
   * The released standings after this round, in the official order. They share no key with `rows` but
   * the public label, which the server keeps unique; check that before joining the two.
   */
  standings: readonly StandingRow[]
  counted: boolean
  entries: number
  minEntries: number
}

/** What the shared studio does at a moment of a reveal, as the game decides from released data. */
export interface StudioCues {
  presenter: 'smug' | 'nervous'
  judge: 'unimpressed' | 'raised'
  /** The gavel's turn around its grip, in radians (0 at rest). */
  gavel: number
  /** The round indicator's words, or null for "ROUND n OF m". */
  indicator: string | null
  /** From this many ms after the release the standings replace the game's picture; null: never. */
  standingsAtMs: number | null
  /** From this many ms after the release nothing in the picture moves any more, and the stage stops drawing frames. */
  settledAtMs: number
  /** The board has the most contrast now: the room and the figures step back. */
  focus: boolean
  /** At most one short line, or null for silence. */
  line: { by: 'presenter' | 'judge'; text: string } | null
  /** What the screen reader may say at this beat (never ahead of the picture); null: the round's result in the stage's usual words. */
  said: string | null
}

/**
 * A game's opt-in for the painted Party studio. A game without it plays on the pixel stage, which
 * stays the fallback for every game; nothing here is required. Both functions draw at device
 * resolution inside the board, from public data only.
 */
export interface StudioHook {
  /**
   * Optional: the game's picture takes the board's whole width while a round is played or closed. The foundation
   * then writes the round, the instruction and the count in one band along the board's top (the top 220 design
   * units below its edge) instead of the right column. Default false: the right column, as before.
   */
  wide?: boolean
  /** While a round is played or closed: the task alone (never anyone's entry). */
  play(ctx: CanvasRenderingContext2D, board: StudioBoard, task: unknown): void
  /** A released round, `ageMs` after its release; `reduced` for reduced motion (static cuts at the same beats). */
  reveal(ctx: CanvasRenderingContext2D, board: StudioBoard, reveal: StudioReveal, ageMs: number, reduced: boolean): StudioCues
}

export interface GameClient {
  facts: GameFacts
  words: GameWords
  /**
   * Optional: the game's pictures in the painted Party studio. Loaded on demand by the Party TV
   * stage alone, so the other pages download neither the code nor the art.
   */
  studio?(): Promise<StudioHook>
  mountInput(host: HTMLElement, ctx: InputContext): InputHandle
  /** A game's own solo result screen (HTML); without it the foundation draws `phonePicture` and `feedback`. */
  mountResult?(host: HTMLElement, ctx: ResultContext): InputHandle
  /** One line about an entry, comparable across players ("47 / 53, off by 12 px"), or the no-entry word. */
  entryText(entry: unknown | null): string
  /**
   * Optional: the same line in a Party room after the reveal, for a game that words it differently there.
   * `round` holds every released entry of the round, to write this one so that it can be told from them.
   */
  partyEntryText?(entry: unknown | null, round: readonly unknown[]): string
  /** The shortest form for tight spaces ("47/53"), or the no-entry word. */
  entryShort(entry: unknown | null): string
  /** Lines about an entry, the same form for every side of a comparison (the final's columns). */
  entryLines(entry: unknown | null): string[]
  /** Two short texts that show why `a` ranks below `b` (the privilege reveal); `exact` when they had to be exact. */
  compare(a: unknown, b: unknown): { a: string; b: string; exact: boolean }
  /** The game's own feedback on a solo result, as lines under its picture (for example your answer and the best one). */
  feedback(entry: unknown | null, show: unknown): string[]
  /** Draws the game's picture on the phone inside `area`; returns the first free row below it. */
  phonePicture(pen: Pen, area: Rect, pic: RoundPicture): number
  phoneOverlay?(ctx: CanvasRenderingContext2D, choice: ScaleChoice, area: Rect, pic: RoundPicture, palette: Palette): void
  /** Draws the game's picture on the stage inside `area`; returns the first free row below it. */
  stagePicture(pen: Pen, area: Rect, pic: RoundPicture): number
  stageOverlay?(ctx: CanvasRenderingContext2D, choice: ScaleChoice, area: Rect, pic: RoundPicture, palette: Palette): void
}

export function defineClient(def: GameClient): GameClient {
  return def
}
