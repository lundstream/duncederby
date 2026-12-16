/**
 * A cut's split as Party shows it (the painted TV, a player's phone, a playing organizer): percent
 * of the released edible counts, "49.6% / 50.4%". This is the one Party formatter; Stream, solo and the
 * pixel stage keep their own (split.ts). DOM-free, so it is unit tested (party-split.test.ts).
 *
 * The numbers here only describe. Who is closer is the server's decision, from the exact counts:
 * - one side is rounded and the other one derived from it, so the two always sum to 100;
 * - one decimal, and as many as three where two cuts of different deviation would look equally far
 *   from half (mirrored cuts too), or an unequal cut would look like an exact half;
 * - what three decimals cannot show is said in words.
 */
import type { CutView } from './view.ts'

export type Halves = Pick<CutView, 'left' | 'right'>

/** |left - right| in cake pixels: the figure the server ranks by. Never shown in Party. */
export const offBy = (c: Halves): number => Math.abs(c.left - c.right)

const MAX_DIGITS = 3

/** Both shares in steps of the last decimal (0.1% at one decimal). The smaller side is rounded, so mirrored cuts mirror. */
function steps(c: Halves, digits: number): { left: number; right: number } {
  const whole = 100 * 10 ** digits
  const total = c.left + c.right
  const small = total > 0 ? Math.floor((2 * Math.min(c.left, c.right) * whole + total) / (2 * total)) : whole / 2
  return c.left <= c.right ? { left: small, right: whole - small } : { left: whole - small, right: small }
}

/** How far from half a cut looks at this precision. */
function shownOff(c: Halves, digits: number): number {
  const s = steps(c, digits)
  return Math.abs(s.left - s.right)
}

/**
 * Decimals for `shown`, the same for all of them: the fewest (one to three) at which none of them looks as far
 * from half as a cut in `round` with another deviation, and none that is unequal looks even.
 * `round` holds the cuts of the same cake they are compared with.
 */
export function digitsFor(shown: readonly Halves[], round: readonly Halves[] = shown): number {
  for (let d = 1; d < MAX_DIGITS; d++) {
    const clear = shown.every((c) => (offBy(c) === 0 || shownOff(c, d) > 0) && round.every((o) => offBy(o) === offBy(c) || shownOff(o, d) !== shownOff(c, d)))
    if (clear) return d
  }
  return MAX_DIGITS
}

/** "49.6% / 50.4%", and what the figures cannot say: an exact half, or an unequal cut that still prints as one. */
export function partySplit(c: Halves, digits: number): { text: string; note: 'Perfect split' | 'Nearly even' | null } {
  const s = steps(c, digits)
  const pct = (n: number): string => `${(n / 10 ** digits).toFixed(digits)}%`
  return { text: `${pct(s.left)} / ${pct(s.right)}`, note: offBy(c) === 0 ? 'Perfect split' : s.left === s.right ? 'Nearly even' : null }
}

/** Whether `c` beat a cut that looks exactly as far from half as it does: then the rank needs words. */
export function closerBeforeRounding(c: Halves, round: readonly Halves[], digits: number): boolean {
  return round.some((o) => offBy(o) > offBy(c) && shownOff(o, digits) === shownOff(c, digits))
}

/** The split with its notes in one line: "49.6% / 50.4%", "50.0% / 50.0% · Perfect split". */
export function splitLine(c: Halves, round: readonly Halves[], digits: number): string {
  const { text, note } = partySplit(c, digits)
  return [text, note, closerBeforeRounding(c, round, digits) ? 'Closer before rounding' : null].filter(Boolean).join(' · ')
}

/** The best possible cut on the cake: "Best cut 49.0% / 51.0%"; "Perfect split" only for equal counts. */
export function referenceLine(best: Halves, digits: number): string {
  const { text, note } = partySplit(best, digits)
  return note === 'Perfect split' ? `Perfect split ${text}` : `Best cut ${text}${note ? ` · ${note}` : ''}`
}

/**
 * A participant's own cut after the reveal, with as many decimals as it takes to tell it from every
 * cut of the round that ranked elsewhere. "Missed" without a cut.
 */
export function partyEntryText(entry: unknown, round: readonly unknown[]): string {
  const c = entry as CutView | null
  if (!c) return 'Missed'
  const cuts = round.filter((e): e is CutView => !!e)
  return splitLine(c, cuts, digitsFor([c], cuts))
}
