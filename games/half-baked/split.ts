/**
 * A cut's split as text. DOM-free, so the views are unit tested.
 *
 * Comparisons always use one form on every side: the split in whole percent and, under it or after
 * it, the distance from a perfect cut in pixels ("Off by 137 px"), counted from the same pixels
 * the server scored. "Almost 50/50" is only ever an addition to those figures, never instead of them.
 */
import { judgeCut } from './scoring.ts'
import type { CutView, HalfBakedShow } from './view.ts'

const cutOf = (v: unknown): CutView | null => (v as CutView | null) ?? null

/** "47 / 53", "Almost 50/50", "Perfect 50/50" or "Missed". Never shows a missed cut as zero. */
export function splitText(cut: CutView | null): string {
  if (!cut) return 'Missed'
  const r = judgeCut(cut.left, cut.right)
  if (r.exact) return 'Perfect 50/50'
  if (r.almost) return 'Almost 50/50'
  return `${r.leftPct} / ${r.rightPct}`
}

/** Shorter form for tight spaces: "47/53" or "Missed". */
export function splitShort(cut: CutView | null): string {
  if (!cut) return 'Missed'
  const r = judgeCut(cut.left, cut.right)
  return `${r.leftPct}/${r.rightPct}`
}

/** Pixels from a perfect cut: |left - right|. */
export function offBy(cut: Pick<CutView, 'left' | 'right'>): number {
  return Math.abs(cut.left - cut.right)
}

/** "Off by 137 px", or "Perfect cut" at 0. */
export function offByText(cut: Pick<CutView, 'left' | 'right'>): string {
  const d = offBy(cut)
  return d === 0 ? 'Perfect cut' : `Off by ${d} px`
}

/**
 * The same lines for any cut, so two sides always compare: the split ("52 / 48"), the distance
 * ("Off by 137 px"), and "Almost 50/50" only as a third line when it applies. A missed cut is "Missed".
 */
export function cutLines(entry: unknown): string[] {
  const c = cutOf(entry)
  if (!c) return ['Missed']
  const r = judgeCut(c.left, c.right)
  const lines = [`${r.leftPct} / ${r.rightPct}`, offByText(c)]
  if (r.almost && !r.exact) lines.push('Almost 50/50')
  return lines
}

/** One comparable line for the phone: "47 / 53, off by 12 px", "50 / 50, perfect cut" or "Missed". */
export function cutLine(entry: unknown): string {
  const c = cutOf(entry)
  if (!c) return 'Missed'
  const r = judgeCut(c.left, c.right)
  const d = offBy(c)
  return `${r.leftPct} / ${r.rightPct}, ${d === 0 ? 'perfect cut' : `off by ${d} px`}`
}

/** Solo feedback: your cut and the best possible cut on the same cake, in the same form. */
export function soloFeedback(entry: unknown, show: unknown): string[] {
  const best = (show as HalfBakedShow | null)?.optimum ?? null
  return [`Your cut: ${cutLine(entry)}`, ...(best ? [`Best cut: ${cutLine(best)}`] : [])]
}

/** Distance from 50/50 in whole displayed percent (0 for "Almost 50/50" and "Perfect 50/50"). */
function shownDistance(cut: CutView): number {
  const r = judgeCut(cut.left, cut.right)
  return Math.abs(r.leftPct - r.rightPct)
}

/**
 * Two cuts side by side in the privilege reveal: the short splits ("44/56"), or, when the rounded
 * splits look the same, each one's exact margin in pixels ("Off by 18 px").
 */
export function compareCuts(a: unknown, b: unknown): { a: string; b: string; exact: boolean } {
  const ca = cutOf(a)
  const cb = cutOf(b)
  if (!ca || !cb) return { a: splitShort(ca), b: splitShort(cb), exact: false }
  const exact = shownDistance(ca) === shownDistance(cb)
  const value = (c: CutView): string => (exact ? `Off by ${offBy(c)} px` : splitShort(c))
  return { a: value(ca), b: value(cb), exact }
}
