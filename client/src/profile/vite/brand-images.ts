/**
 * Build-time images made from the sprites, always in DEFAULT_PALETTE: the favicon and the Apple
 * touch icon. Everything is composed on a virtual grid and scaled up by whole numbers with
 * nearest-neighbor sampling. Node only.
 *
 * Adapted from the landing repository: the social preview image is left out (the game is not
 * shared as a page with a preview).
 */
import { createRequire } from 'node:module'
import { DEFAULT_PALETTE } from '@duncederby/shared/profile/defaults.ts'
import { PALETTES, type ColorName, type Palette } from '@duncederby/shared/profile/palettes.ts'
import { blit, emptyGrid, fillRect, renderRgba, scaled, type PixelGrid } from '@duncederby/shared/profile/sprites/grid.ts'
import { resolveSprite } from '@duncederby/shared/profile/sprites/manifest.ts'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs') as typeof import('pngjs')

export function encodePng(grid: PixelGrid, palette: Palette, factor = 1, background?: ColorName): Buffer {
  let g = grid
  if (background) {
    g = emptyGrid(grid.width, grid.height)
    fillRect(g, 0, 0, g.width, g.height, background)
    blit(g, grid, 0, 0)
  }
  const big = scaled(g, factor)
  const png = new PNG({ width: big.width, height: big.height })
  png.data = Buffer.from(renderRgba(big, palette))
  return PNG.sync.write(png, { colorType: 6 })
}

/** A .ico file holding PNG images (supported by every current browser). */
export function encodeIco(pngs: Array<{ size: number; data: Buffer }>): Buffer {
  const header = Buffer.alloc(6 + 16 * pngs.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  let offset = header.length
  pngs.forEach((p, i) => {
    const e = 6 + i * 16
    header.writeUInt8(p.size >= 256 ? 0 : p.size, e)
    header.writeUInt8(p.size >= 256 ? 0 : p.size, e + 1)
    header.writeUInt8(0, e + 2)
    header.writeUInt8(0, e + 3)
    header.writeUInt16LE(1, e + 4)
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(p.data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += p.data.length
  })
  return Buffer.concat([header, ...pngs.map((p) => p.data)])
}

/** Centers `src` inside a new grid of the given size. */
function centered(src: PixelGrid, width: number, height: number): PixelGrid {
  const out = emptyGrid(width, height)
  blit(out, src, Math.floor((width - src.width) / 2), Math.floor((height - src.height) / 2))
  return out
}

export interface BrandImage {
  fileName: string
  contentType: string
  data: Buffer
}

export function buildBrandImages(): BrandImage[] {
  const palette = PALETTES[DEFAULT_PALETTE]
  const cap16 = resolveSprite('dunce-cap-16')
  const cap32 = resolveSprite('dunce-cap-32')

  const ico = encodeIco([
    { size: 16, data: encodePng(centered(cap16, 16, 16), palette, 1) },
    { size: 32, data: encodePng(centered(cap16, 16, 16), palette, 2) },
  ])

  // 180 x 180, opaque (iOS fills transparency with black): the 32 px cap at 5x on the page color.
  const touch = encodePng(centered(cap32, 36, 36), palette, 5, 'bg')

  return [
    { fileName: 'favicon.ico', contentType: 'image/x-icon', data: ico },
    { fileName: 'apple-touch-icon.png', contentType: 'image/png', data: touch },
  ]
}
