/**
 * What the browser sees of The Judge's Rule: shared by the server part and the screens. Nothing here
 * is an answer: the rule and the final verdicts reach a player only after their own run is done
 * (solo) or at the reveal (rooms).
 */
import type { Card } from './cards.ts'

export const REASONS = ['sure', 'two-theories', 'guessed'] as const
export type Reason = (typeof REASONS)[number]

/**
 * A run goes investigate -> predict in a room (the call opens the three final cards; at 60 s the
 * clock calls for everyone still investigating). Solo keeps the lab's steps: investigate -> theory
 * -> predict -> done, and a scored puzzle asks 'reason' between the locked answers and the result.
 */
export type RunPhase = 'investigate' | 'theory' | 'predict' | 'reason' | 'done'

/** The task as every role sees it: the two start cards and the cards on the table. */
export interface JudgeTask {
  yes: Card
  no: Card
  /** The cards a player may ask about, in table order. */
  table: Card[]
  /** "Practice" or "Puzzle 2" in solo; null in a room. */
  label: string | null
  practice: boolean
}

export interface UsefulView {
  card: Card
  /** The Judge's verdict on the card. */
  yes: boolean
  /** A rule that still fit at the call and disagrees with the true rule on this card. */
  rival: string
  /** Whether the card's verdict would have left exactly one rule. */
  settles: boolean
}

/** A player's own view of their run. */
export interface RunView {
  practice: boolean
  phase: RunPhase
  yes: Card
  no: Card
  /** Cards not asked about yet, in table order. */
  table: Card[]
  asked: Array<{ card: Card; yes: boolean }>
  /** Solo: the player's theory, as they wrote it (shown as text, never as HTML). */
  theory: string | null
  /** From the predict phase on. */
  finals: Card[] | null
  /** The player's own answers: null where not answered yet. */
  answers: Array<boolean | null>
  /** The clock called for this player (a room at 60 s). */
  calledByClock: boolean
  /** Solo, when done: everything derived from the answers. */
  verdicts: boolean[] | null
  rule: string | null
  solved: boolean | null
  correct: number | null
  /** How many rules were consistent at the call (solo, when done). */
  consistent: number | null
  /** Solo, scored, when done: whether "Show a useful card" is offered, and the card once asked for. */
  usefulAvailable: boolean
  useful: UsefulView | null
  /** Solo, scored, when done: a one-line result to share; never the answer. */
  share: string | null
}

/** A locked set of answers before the reveal: the owner's own. */
export interface LockedView {
  answers: Array<boolean | null>
  cards: number
}

/** An entry at the reveal. */
export interface EntryView {
  answers: Array<boolean | null>
  /** Cards asked about. */
  cards: number
  correct: number
}

/** The room at the reveal. */
export interface JudgeShow {
  finals: Array<{ card: Card; verdict: boolean; yes: number; no: number }>
  /** The card the room split on most (the highest of the smaller count), ties by card order. */
  focus: number
  /** Every card had all answers on one side. */
  agreed: boolean
  /** The rule in words. */
  rule: string
}
