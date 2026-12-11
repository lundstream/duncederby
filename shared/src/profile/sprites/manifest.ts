/**
 * The asset manifest: every sprite the game draws goes through this list.
 *
 * Every entry is a grid of palette roles, drawn in whichever palette is active. Code-drawn sprites
 * (the scale, the knife, the caps, the wordmark) come from the landing repository. The cast (the
 * Host and the Judge) is converted from hand-drawn PNGs at build time by scripts/build-sprites.ts
 * into cast.generated.ts; the build stops if a PNG pixel is not an exact Chalkboard color.
 *
 * Adapted from the landing repository: no replacement-PNG overrides at runtime, and the landing's
 * placeholder host (32 x 32), viewer avatars, brain cell and ROTTED stamp are not part of the game.
 */
import { castHost, castJudge } from './art/cast.generated.ts'
import { castCap, castChat } from './art/cast-extras.ts'
import { dunceCap16, dunceCap32 } from './art/dunce-cap.ts'
import { knife } from './art/knife.ts'
import { MAX_TILT_STEP, SCALE_BEAMS, beamSpriteId, scaleBase, scalePan } from './art/scale.ts'
import { wordmark } from './art/wordmark.ts'
import type { PixelGrid } from './grid.ts'

export interface SpriteEntry {
  /** Stable id. */
  id: string
  description: string
  /** The grid. Its size is the sprite's size. */
  placeholder: PixelGrid
}

const entries: SpriteEntry[] = [
  { id: 'cast-host', description: 'The Host (hand-drawn, converted from PNG)', placeholder: castHost },
  { id: 'cast-judge', description: 'The Judge with his sign (hand-drawn, converted from PNG)', placeholder: castJudge },
  { id: 'cast-chat', description: 'The plain Chat figure: the Challenger on the host screen', placeholder: castChat },
  { id: 'cast-cap', description: 'Dunce cap overlay for 48 px figures, paper-shade edge on the head', placeholder: castCap },
  { id: 'logo-wordmark', description: 'The DUNCE DERBY wordmark with the cap', placeholder: wordmark },
  { id: 'dunce-cap-16', description: 'Dunce cap, small: favicon, loser icon', placeholder: dunceCap16 },
  { id: 'dunce-cap-32', description: 'Dunce cap, large: the phone of a capped Challenger', placeholder: dunceCap32 },
  { id: 'knife', description: 'Cut marker; blade seam on the cut', placeholder: knife },
  { id: 'scale-base', description: 'Scale post and foot', placeholder: scaleBase },
  ...SCALE_BEAMS.map((g, i) => {
    const step = i - MAX_TILT_STEP
    return { id: beamSpriteId(step), description: `Scale beam, tilt step ${step}`, placeholder: g }
  }),
  { id: 'scale-pan', description: 'Scale pan on its stem', placeholder: scalePan },
]

export const SPRITES: readonly SpriteEntry[] = entries
export const SPRITE_IDS: readonly string[] = entries.map((e) => e.id)

const byId = new Map(entries.map((e) => [e.id, e]))

export function spriteEntry(id: string): SpriteEntry {
  const e = byId.get(id)
  if (!e) throw new Error(`No sprite "${id}" in the manifest`)
  return e
}

export function spriteFileName(id: string): string {
  return `${id}.png`
}

/** Grids that replace entries, keyed by sprite id. Kept for the copied PNG validation tests. */
export type SpriteOverrides = Readonly<Record<string, PixelGrid>>

/** The grid to draw for an id. */
export function resolveSprite(id: string, overrides: SpriteOverrides = {}): PixelGrid {
  return overrides[id] ?? spriteEntry(id).placeholder
}
