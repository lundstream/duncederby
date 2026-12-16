/** Half Baked's words for the formats' screens (DOM-free, so the views are unit tested with them). */
import type { GameWords } from '../../client/src/kit/contract.ts'
import { partyEntryText } from './party-split.ts'
import { cutLine } from './split.ts'

export const words: GameWords = {
  replay: 'Nobody cut · new cake',
  replayShort: 'New cake',
  entries: 'cuts',
  entered: 'cut',
  playing: 'Cutting',
  locked: 'Cut locked',
  none: 'No cut',
  closer: 'Closer to 50/50',
  yoursIn: 'Your cut is in.',
  yourLast: 'Your last cut',
  missed: 'You missed the cut.',
  missedShort: 'Missed the cut',
}

/** What the views need of the game as text. */
export const text = { words, entryText: cutLine, partyEntryText }
