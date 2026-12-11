/**
 * The puzzles: the practice and one per test day. Server only: the browser never receives a rule
 * or a verdict before the Judge gives it.
 *
 * These are verified; do not change cards or order. puzzles.test.ts recomputes every verdict from
 * the rule and the cards, checks that the investigation cards can tell the true rule from every
 * other rule that fits the two start cards and that no such rule gives the same three final
 * verdicts, checks each puzzle's shortest proof, and checks that no two days share the same
 * sequence of final verdicts (day 2's final order and day 3's cards were changed for that).
 */
import type { Rule } from './rules.ts'

export interface Puzzle {
  rule: Rule
  /** The approved start card. */
  yes: string
  /** The rejected start card. */
  no: string
  /** The seven cards the player may ask about, in the order shown. */
  investigation: readonly string[]
  /**
   * The answer key in words: the rule, then the Judge's verdicts on the three final cards. Server only:
   * the tests look for it in the built bundle and in every message sent before a reveal.
   */
  answer: string
  /** The three final cards in order, with the Judge's verdicts. */
  finals: ReadonlyArray<readonly [card: string, yes: boolean]>
}

export const PRACTICE: Puzzle = {
  rule: [{ prop: 'pattern', value: 'striped' }],
  answer: 'Striped. H YES, L YES, F NO.',
  yes: 'E',
  no: 'J',
  investigation: ['A', 'B', 'C', 'D', 'G', 'I', 'K'],
  finals: [
    ['H', true],
    ['L', true],
    ['F', false],
  ],
}

export const DAYS: Readonly<Record<number, Puzzle>> = {
  1: {
    rule: [{ prop: 'dots', value: 'two' }],
    answer: 'Exactly two dots. H NO, I YES, C NO.',
    yes: 'A',
    no: 'J',
    investigation: ['B', 'D', 'E', 'F', 'G', 'K', 'L'],
    finals: [
      ['H', false],
      ['I', true],
      ['C', false],
    ],
  },
  2: {
    rule: [
      { prop: 'pattern', value: 'striped' },
      { prop: 'shape', value: 'square' },
    ],
    answer: 'Striped squares. G YES, H NO, J NO.',
    yes: 'E',
    no: 'A',
    investigation: ['B', 'C', 'D', 'F', 'I', 'K', 'L'],
    finals: [
      ['G', true],
      ['H', false],
      ['J', false],
    ],
  },
  3: {
    rule: [{ prop: 'shape', value: 'triangle' }],
    answer: 'Triangles. J YES, L NO, I YES.',
    yes: 'B',
    no: 'F',
    investigation: ['A', 'C', 'D', 'E', 'G', 'H', 'K'],
    finals: [
      ['J', true],
      ['L', false],
      ['I', true],
    ],
  },
}

export default DAYS

/** The scored puzzles a room draws from, in order. */
export const ROOM_PUZZLES: readonly Puzzle[] = [DAYS[1] as Puzzle, DAYS[2] as Puzzle, DAYS[3] as Puzzle]
