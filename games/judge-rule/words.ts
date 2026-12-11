/** The Judge's Rule's words for the formats' screens (DOM-free, so the views are unit tested with them). */
import type { GameWords } from '../../client/src/kit/contract.ts'
import { entryLine } from './text.ts'

export const words: GameWords = {
  replay: 'No answers · new puzzle',
  replayShort: 'New puzzle',
  entries: 'answers',
  entered: 'locked',
  playing: 'Investigating',
  locked: 'Locked',
  none: 'No answers',
  closer: 'More right, or fewer cards',
  yoursIn: 'Your answers are in.',
  yourLast: 'Your last round',
  missed: 'You gave no answer.',
  missedShort: 'No answers',
}

export const text = { words, entryText: entryLine }
