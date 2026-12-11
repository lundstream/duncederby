/** Think Like Everyone Else's words for the formats' screens (DOM-free, so the views are unit tested with them). */
import type { GameWords } from '../../client/src/kit/contract.ts'
import type { VoteView } from './view.ts'

export const words: GameWords = {
  replay: 'Too few votes · new pictures',
  replayShort: 'New pictures',
  entries: 'votes',
  entered: 'voted',
  playing: 'Picking',
  locked: 'Voted',
  none: 'No vote',
  closer: 'More people picked it',
  yoursIn: 'Your vote is in.',
  yourLast: 'Your last vote',
  missed: 'You did not vote.',
  missedShort: 'No vote',
}

/** "Mug, 2 others picked it", or "No vote". */
export function voteLine(entry: unknown): string {
  const v = entry as VoteView | null
  if (!v) return 'No vote'
  return `${v.label}, ${v.same === 0 ? 'nobody else' : `${v.same} ${v.same === 1 ? 'other' : 'others'}`} picked it`
}

/** "Mug, 2" for tight spaces. */
export function voteShort(entry: unknown): string {
  const v = entry as VoteView | null
  return v ? `${v.label}, ${v.same}` : 'No vote'
}

export const text = { words, entryText: voteLine }
