/**
 * Reaction lines for Half Baked. All of them live here so they are easy to change.
 *
 * Tone: dry and self-ironic. A great cut gets a calm, impressed line, never a joke. No memes and
 * no slang that will date. Lines in `great` must not claim the halves are exactly equal (that is
 * what `perfect` is for, and it is only used when the pixel counts are identical).
 */
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import type { CutResult } from './scoring.ts'

export const LINES = {
  /** Only for exactly equal pixel counts. */
  perfect: [
    'Exactly even. The scale has nothing to add.',
    'Pixel for pixel the same. Quietly impressive.',
    'A perfect split. Nobody at this table can complain.',
  ],
  great: [
    'Very close. The scale needed a moment to decide.',
    'Nearly even. Somebody has done this before.',
    'A steady hand. The difference is a few crumbs.',
    'That is a fair cut. Suspiciously fair.',
    'Calm, precise and slightly annoying to compete with.',
  ],
  average: [
    'Close enough for a birthday. Not for a judge.',
    'One half is having a slightly better day.',
    'You aimed for the middle and found its neighbor.',
    'A respectable cut with a visible lean.',
    'Fair-ish. Someone gets the bigger slice and pretends not to notice.',
    'The scale noticed. It always does.',
  ],
  terrible: [
    'That is not a half. That is a suggestion.',
    'One of these pieces is a whole cake with a small passenger.',
    'The scale has filed a complaint.',
    'Bold of you to call that a cut.',
    'Your chat is already typing.',
    'Geometry was optional, apparently.',
    'Somewhere, a knife is disappointed in you.',
  ],
} as const satisfies Record<string, readonly string[]>

/** The reaction to a cut. Deterministic for a cake seed and cut, so replays read the same. */
export function reactionLine(result: CutResult, key: number | string = 0): string {
  const pool = result.exact ? LINES.perfect : LINES[result.band]
  const index = hashSeed(`${key}|${result.left}|${result.right}`) % pool.length
  return pool[index] as string
}
