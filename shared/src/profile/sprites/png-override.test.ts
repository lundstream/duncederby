import { describe, expect, it } from 'vitest'
import { hexToRgb } from '../color.ts'
import { SOURCE_PALETTE } from '../defaults.ts'
import { PALETTE_IDS, PALETTES } from '../palettes.ts'
import { colorNameAt, renderRgba } from './grid.ts'
import { SPRITES, SPRITE_IDS } from './manifest.ts'
import { SpriteOverrideError, gridFromSourcePng, spriteIdFromFileName, type RgbaImage } from './png-override.ts'

const source = PALETTES[SOURCE_PALETTE]

function image(width: number, height: number, pixels: Array<[number, number, string, number?]>): RgbaImage {
  const data = new Uint8Array(width * height * 4)
  for (const [x, y, hex, alpha = 255] of pixels) {
    const [r, g, b] = hexToRgb(hex)
    data.set([r, g, b, alpha], (y * width + x) * 4)
  }
  return { width, height, data }
}

describe('gridFromSourcePng', () => {
  it('maps each source color to its role and keeps full transparency', () => {
    const img = image(3, 1, [
      [0, 0, source.colors.outline],
      [2, 0, source.colors.cake],
    ])
    const grid = gridFromSourcePng('assets/sprites/x.png', img, { width: 3, height: 1 }, source)
    expect([...grid.data].map(colorNameAt)).toEqual(['outline', null, 'cake'])
  })

  it('renders a replacement in every palette using only that palette (recolors like a placeholder)', () => {
    const img = image(2, 1, [
      [0, 0, source.colors.paper],
      [1, 0, source.colors['paper-shade']],
    ])
    const grid = gridFromSourcePng('a.png', img, { width: 2, height: 1 }, source)
    for (const id of PALETTE_IDS) {
      const p = PALETTES[id]
      const rgba = renderRgba(grid, p)
      expect([...rgba.slice(0, 3)]).toEqual([...hexToRgb(p.colors.paper)])
      expect([...rgba.slice(4, 7)]).toEqual([...hexToRgb(p.colors['paper-shade'])])
    }
  })

  it('rejects a color outside the source palette and names the file and the color', () => {
    const img = image(2, 2, [[1, 1, '#ff00ff']])
    expect(() => gridFromSourcePng('assets/sprites/dunce-cap-16.png', img, { width: 2, height: 2 }, source)).toThrowError(
      /assets\/sprites\/dunce-cap-16\.png: colors outside the source palette \(Chalkboard\): #ff00ff \(1 px, first at 1,1\)/,
    )
  })

  it('rejects a color from another palette (only the source palette is allowed)', () => {
    const img = image(1, 1, [[0, 0, PALETTES['arcade-night'].colors.cake]])
    expect(() => gridFromSourcePng('a.png', img, { width: 1, height: 1 }, source)).toThrow(SpriteOverrideError)
  })

  it('rejects partly transparent pixels', () => {
    const img = image(1, 1, [[0, 0, source.colors.cake, 128]])
    expect(() => gridFromSourcePng('a.png', img, { width: 1, height: 1 }, source)).toThrowError(/partly transparent pixels.*0,0.*alpha 128/)
  })

  it('rejects the wrong size', () => {
    expect(() => gridFromSourcePng('a.png', image(32, 32, []), { width: 16, height: 16 }, source)).toThrowError(/32x32 px.*exactly 16x16/)
  })
})

describe('spriteIdFromFileName', () => {
  it('accepts manifest ids', () => {
    expect(spriteIdFromFileName('assets/sprites/dunce-cap-16.png', SPRITE_IDS)).toBe('dunce-cap-16')
  })

  it('rejects unknown names with the list of ids', () => {
    expect(() => spriteIdFromFileName('assets/sprites/dunce-cap.png', SPRITE_IDS)).toThrowError(/does not match any sprite id.*dunce-cap-16/)
  })
})

describe('manifest', () => {
  it('has unique ids', () => {
    expect(new Set(SPRITE_IDS).size).toBe(SPRITE_IDS.length)
  })

  it('renders every placeholder in every palette with that palette only', () => {
    for (const id of PALETTE_IDS) {
      const allowed = new Set(Object.values(PALETTES[id].colors))
      for (const s of SPRITES) {
        const rgba = renderRgba(s.placeholder, PALETTES[id])
        for (let i = 0; i < rgba.length; i += 4) {
          if (rgba[i + 3] === 0) continue
          const hex = `#${[rgba[i], rgba[i + 1], rgba[i + 2]].map((c) => (c as number).toString(16).padStart(2, '0')).join('')}`
          expect(allowed.has(hex), `${s.id} in ${id}: ${hex}`).toBe(true)
        }
      }
    }
  })
})
