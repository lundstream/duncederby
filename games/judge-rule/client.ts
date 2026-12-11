/**
 * The Judge's Rule in the browser: HTML screens for the input and the solo result (screens.ts), the
 * pixel pictures for the phone and the stage (draw.ts), and the words the formats use. Imports
 * nothing from the server part: puzzles, rules and verdicts never reach the bundle.
 */
import { defineClient } from '../../client/src/kit/contract.ts'
import { phonePicture, stagePicture } from './draw.ts'
import { facts } from './game.ts'
import { mountInput, mountResult } from './screens.ts'
import { entryLine, entryShort } from './text.ts'
import type { EntryView } from './view.ts'
import { words } from './words.ts'

const lines = (entry: unknown): string[] => {
  const e = entry as EntryView | null
  return e ? [`${e.correct} of 3`, `${e.cards} ${e.cards === 1 ? 'card' : 'cards'}`] : ['No entry']
}

export default defineClient({
  facts,
  words,
  mountInput,
  mountResult,
  entryText: entryLine,
  entryShort,
  entryLines: lines,
  // The two entries are already exact: right answers, then cards asked.
  compare: (a, b) => ({ a: entryLine(a), b: entryLine(b), exact: false }),
  feedback: () => [],
  phonePicture,
  stagePicture,
})
