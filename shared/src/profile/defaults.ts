/**
 * The one place where the default look is chosen.
 *
 * DEFAULT_PALETTE and DEFAULT_FONT apply when the URL has no ?palette= parameter. The favicon is
 * generated in DEFAULT_PALETTE at build time.
 *
 * SOURCE_PALETTE is the palette that hand-drawn PNG sprites are drawn in. Each of its colors stands
 * for one role, so a PNG is recolored into whichever palette is active. The landing repository
 * draws in Party Paper; the game's cast sprites (docs/reference/sprites/*_chalkboard.png) are drawn
 * in Chalkboard, so the game's source palette is Chalkboard. Once PNGs exist, do not change it.
 */
import type { FontId } from './fonts.ts'
import type { PaletteId } from './palettes.ts'

export const DEFAULT_PALETTE: PaletteId = 'chalkboard'
export const DEFAULT_FONT: FontId = 'jersey-10'
export const SOURCE_PALETTE: PaletteId = 'chalkboard'
