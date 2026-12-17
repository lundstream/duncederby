/**
 * Hold My Chalk in the browser: the four screens (the press, the phone's picture, the stage's pictures)
 * and the words the formats use. Imports nothing from the server part: the desk is public, and where a
 * chalk stopped comes from the server, with the release.
 */
import { defineClient } from '../../client/src/kit/contract.ts'
import { phonePicture, stagePicture } from './draw.ts'
import { facts } from './game.ts'
import { mountInput } from './input.ts'
import { compareStops, partyStopLine, soloFeedback, stopLine, stopLines, stopShort, words } from './words.ts'

export default defineClient({
  facts,
  words,
  mountInput,
  entryText: stopLine,
  partyEntryText: (entry) => partyStopLine(entry),
  entryShort: stopShort,
  entryLines: stopLines,
  compare: compareStops,
  feedback: soloFeedback,
  phonePicture,
  stagePicture,
  // The painted Party studio's pictures: a chunk of its own, loaded by the Party TV alone.
  studio: () => import('./studio.ts').then((m) => m.default),
})
