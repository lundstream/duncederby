/** A cut's split as text. DOM-free, so the phone's view model can be unit tested. */
import { judgeCut } from '@duncederby/shared/half-baked/scoring.ts'
import type { CutView } from '@duncederby/shared/protocol.ts'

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
