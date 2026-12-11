/**
 * Turns a hand-made replacement PNG into a palette-role grid, or explains exactly why it cannot.
 *
 * Replacement PNGs are drawn in the SOURCE_PALETTE (src/profile/defaults.ts). Every opaque pixel
 * must be exactly one of its 16 colors; that color names a role, and the sprite is then drawn
 * in whichever palette is active, like a code-drawn placeholder. Fully transparent pixels are
 * allowed; partly transparent pixels and any other color are errors that stop the build.
 */
import { rgbToHex } from '../color.ts'
import { ROLES, type Palette } from '../palettes.ts'
import { colorIndex, emptyGrid, type PixelGrid } from './grid.ts'

export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

export class SpriteOverrideError extends Error {
  override name = 'SpriteOverrideError'
}

/** How many offending colors or pixels an error message lists at most. */
const MAX_LISTED = 8

export function gridFromSourcePng(file: string, image: RgbaImage, expected: { width: number; height: number }, source: Palette): PixelGrid {
  if (image.width !== expected.width || image.height !== expected.height) {
    throw new SpriteOverrideError(
      `${file} is ${image.width}x${image.height} px, but this sprite must be exactly ${expected.width}x${expected.height} px (1 image pixel = 1 virtual pixel, no upscaling).`,
    )
  }
  const lookup = new Map<string, number>(ROLES.map((role) => [source.colors[role], colorIndex(role)]))
  const grid = emptyGrid(image.width, image.height)
  const badColors = new Map<string, { count: number; first: string }>()
  const partial: string[] = []

  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const o = (y * image.width + x) * 4
      const a = image.data[o + 3] as number
      if (a === 0) continue
      const hex = rgbToHex([image.data[o] as number, image.data[o + 1] as number, image.data[o + 2] as number])
      if (a !== 255) {
        if (partial.length < MAX_LISTED) partial.push(`${x},${y} (${hex}, alpha ${a})`)
        continue
      }
      const index = lookup.get(hex)
      if (index === undefined) {
        const seen = badColors.get(hex)
        if (seen) seen.count++
        else badColors.set(hex, { count: 1, first: `${x},${y}` })
        continue
      }
      grid.data[y * image.width + x] = index
    }
  }

  const problems: string[] = []
  if (badColors.size > 0) {
    const listed = [...badColors.entries()]
      .slice(0, MAX_LISTED)
      .map(([hex, s]) => `${hex} (${s.count} px, first at ${s.first})`)
      .join(', ')
    const more = badColors.size > MAX_LISTED ? ` and ${badColors.size - MAX_LISTED} more` : ''
    problems.push(`colors outside the source palette (${source.name}): ${listed}${more}`)
  }
  if (partial.length > 0) problems.push(`partly transparent pixels (only alpha 0 or 255 is allowed): ${partial.join(', ')}`)
  if (problems.length > 0) {
    const allowed = ROLES.map((r) => `${r} ${source.colors[r]}`).join(', ')
    throw new SpriteOverrideError(`${file}: ${problems.join('; ')}. Allowed colors: ${allowed}.`)
  }
  return grid
}

/** Checks that a file name in assets/sprites/ belongs to a manifest entry; returns the sprite id. */
export function spriteIdFromFileName(file: string, knownIds: readonly string[]): string {
  const name = file.replace(/\\/g, '/').split('/').pop() ?? file
  const m = /^([a-z0-9-]+)\.png$/.exec(name)
  if (!m || !knownIds.includes(m[1] as string)) {
    throw new SpriteOverrideError(
      `${file} does not match any sprite id in src/profile/sprites/manifest.ts. Name it <id>.png with one of: ${knownIds.join(', ')}.`,
    )
  }
  return m[1] as string
}
