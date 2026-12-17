/** Hold My Chalk's words for the formats' screens (DOM-free, so they are unit tested). */
import type { GameWords } from '../../client/src/kit/contract.ts'
import type { StopView } from './view.ts'

export const words: GameWords = {
  replay: 'Nobody stopped it · new desk',
  replayShort: 'New desk',
  entries: 'stops',
  entered: 'stopped',
  playing: 'Rolling',
  locked: 'Stopped',
  none: 'No stop',
  closer: 'Closer to the edge',
  yoursIn: 'Your stop is in.',
  yourLast: 'Your last stop',
  missed: 'You did not stop it.',
  missedShort: 'No stop',
}

const stopOf = (v: unknown): StopView | null => (v as StopView | null) ?? null

/** "12 mm from the edge", "Over the edge by 30 mm", or "No stop". The same form on every screen. */
export function stopLine(entry: unknown): string {
  const s = stopOf(entry)
  if (!s) return words.none
  return s.fell ? `Over the edge by ${s.distanceMm} mm` : `${s.distanceMm} mm from the edge`
}

/** A space a line is never broken at. */
const KEEP = ' '

/**
 * The same line for a Party phone ("You: 12 mm from the edge"), with the figure kept to its unit and the
 * phrase kept whole, so a narrow phone breaks it as "You: 12 mm / from the edge" or "You: Over the edge / by 30 mm".
 */
export function partyStopLine(entry: unknown): string {
  const s = stopOf(entry)
  if (!s) return words.none
  return s.fell ? `Over the edge by${KEEP}${s.distanceMm}${KEEP}mm` : `${s.distanceMm}${KEEP}mm from${KEEP}the${KEEP}edge`
}

/** For tight spaces: "12 mm", "Over 30 mm", "No stop". */
export function stopShort(entry: unknown): string {
  const s = stopOf(entry)
  if (!s) return words.none
  return s.fell ? `Over ${s.distanceMm} mm` : `${s.distanceMm} mm`
}

/** Two lines, the same form for every side of a comparison (the final's columns). */
export function stopLines(entry: unknown): string[] {
  const s = stopOf(entry)
  if (!s) return [words.none]
  return s.fell ? ['Over the edge', `by ${s.distanceMm} mm`] : [`${s.distanceMm} mm`, 'from the edge']
}

/** Two stops side by side (the privilege reveal): always exact, in whole millimetres. */
export function compareStops(a: unknown, b: unknown): { a: string; b: string; exact: boolean } {
  return { a: stopShort(a), b: stopShort(b), exact: true }
}

/** "6.21 s": a press on the phone's own clock, for the solo result. */
export function seconds(ms: number): string {
  return `${(Math.floor(ms / 10) / 100).toFixed(2)} s`
}

/** Solo: your stop, and the best possible stop on the same desk with when it came. */
export function soloFeedback(entry: unknown, show: unknown): string[] {
  const best = (show as { best?: StopView } | null)?.best ?? null
  const mine = stopOf(entry)
  return [
    `Your stop: ${stopLine(mine)}${mine ? ` at ${seconds(mine.elapsedMs)}` : ''}`,
    ...(best ? [`Best possible: ${stopLine(best)} at ${seconds(best.elapsedMs)}`] : []),
  ]
}

/** What the views need of the game as text. */
export const text = { words, entryText: stopLine, partyEntryText: (e: unknown) => partyStopLine(e) }
