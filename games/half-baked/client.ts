/**
 * Half Baked in the browser: the four screens (input, phone picture, stage pictures) and the words
 * the formats use. Imports nothing from the server part: the cake is public, and the score comes
 * from the server's pixel counts in the entry views.
 */
import { defineClient } from '../../client/src/kit/contract.ts'
import { phoneOverlay, phonePicture, stageOverlay, stagePicture } from './draw.ts'
import { facts } from './game.ts'
import { mountInput } from './input.ts'
import { partyEntryText } from './party-split.ts'
import { compareCuts, cutLine, cutLines, soloFeedback, splitShort } from './split.ts'
import { words } from './words.ts'

export default defineClient({
  facts,
  words,
  mountInput,
  entryText: cutLine,
  partyEntryText,
  entryShort: splitShort,
  feedback: soloFeedback,
  entryLines: cutLines,
  compare: compareCuts,
  phonePicture,
  phoneOverlay,
  stagePicture,
  stageOverlay,
  // The painted Party studio's pictures: a chunk of its own, loaded by the Party TV alone.
  studio: () => import('./studio.ts').then((m) => m.default),
})
