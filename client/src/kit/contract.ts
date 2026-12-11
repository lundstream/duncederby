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
  /** The round just reached this phone: the start cue is showing. */
  cue(): boolean
  /** The format's one line about the round ("Round 2: 4 advance", "Final: you vs the Host"). */
  intro: string
  /** Lines the foundation needs shown (a lost connection). */
  notes(): string[]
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
}

export interface GameClient {
  facts: GameFacts
  words: GameWords
  mountInput(host: HTMLElement, ctx: InputContext): InputHandle
  /** One line about an entry, comparable across players ("47 / 53, off by 12 px"), or the no-entry word. */
  entryText(entry: unknown | null): string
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
