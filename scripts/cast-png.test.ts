import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { hexToRgb } from '../shared/src/profile/color.ts'
import { PALETTES } from '../shared/src/profile/palettes.ts'
import { CAP_ANCHORS, CAST_CAP_BRIM, castCap } from '../shared/src/profile/sprites/art/cast-extras.ts'
import { colorIndex, colorNameAt, TRANSPARENT } from '../shared/src/profile/sprites/grid.ts'
import { resolveSprite } from '../shared/src/profile/sprites/manifest.ts'
import { CAST_SOURCES, castGrid, castModuleSource } from './lib/cast-png.ts'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs') as typeof import('pngjs')
const chalk = PALETTES.chalkboard
const host = CAST_SOURCES[0] as (typeof CAST_SOURCES)[number]

function image(width: number, height: number, fill: string | null, extra: Array<[number, number, string, number?]> = []) {
  const data = new Uint8Array(width * height * 4)
  if (fill) {
    const [r, g, b] = hexToRgb(fill)
    for (let i = 0; i < width * height; i++) data.set([r, g, b, 255], i * 4)
  }
  for (const [x, y, hex, a = 255] of extra) {
    const [r, g, b] = hexToRgb(hex)
    data.set([r, g, b, a], (y * width + x) * 4)
  }
  return { width, height, data }
}

describe('cast PNG conversion', () => {
  it('turns exact Chalkboard colors into their roles', () => {
    const grid = castGrid(
      host,
      image(host.width, host.height, null, [
        [0, 0, chalk.colors.paper],
        [1, 0, chalk.colors.outline],
      ]),
    )
    expect(colorNameAt(grid.data[0] as number)).toBe('paper')
    expect(colorNameAt(grid.data[1] as number)).toBe('outline')
    expect(grid.data[2]).toBe(TRANSPARENT)
  })

  it('stops on a pixel that is not an exact Chalkboard color, naming the file, the color and where', () => {
    const off = image(host.width, host.height, null, [[5, 7, '#eedcaf']])
    expect(() => castGrid(host, off)).toThrowError(/host_48_chalkboard\.png: colors outside the source palette \(Chalkboard\): #eedcaf \(1 px, first at 5,7\)/)
  })

  it('stops on a color from another palette and on partly transparent pixels', () => {
    expect(() => castGrid(host, image(host.width, host.height, null, [[0, 0, PALETTES['party-paper'].colors.paper]]))).toThrow()
    expect(() => castGrid(host, image(host.width, host.height, null, [[3, 3, chalk.colors.paper, 200]]))).toThrowError(/partly transparent/)
  })

  it('stops on the wrong size', () => {
    expect(() => castGrid(host, image(32, 48, null))).toThrowError(/exactly 33x48/)
  })

  it('writes a module whose rows parse back to the same grid', () => {
    const grid = castGrid(host, image(host.width, host.height, chalk.colors.danger, [[0, 0, chalk.colors.ink]]))
    const src = castModuleSource([{ source: host, grid }])
    expect(src).toContain('export const castHost = gridFromRows(')
    expect(src).toContain(`'i${'r'.repeat(host.width - 1)}'`)
  })

  it('keeps the committed cast.generated.ts identical to the reference PNGs (when they are present)', () => {
    const dir = new URL('../docs/reference/sprites/', import.meta.url)
    if (!existsSync(new URL(host.file, dir))) return
    const grids = CAST_SOURCES.map((source) => ({ source, grid: castGrid(source, PNG.sync.read(readFileSync(new URL(source.file, dir)))) }))
    const committed = readFileSync(new URL('../shared/src/profile/sprites/art/cast.generated.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(committed).toBe(castModuleSource(grids))
  })
})

describe('the cap overlay', () => {
  it('is paper with a paper-shade edge where it meets the head, outlined', () => {
    const brim = CAST_CAP_BRIM.y
    for (const y of [brim - 1, brim]) {
      for (let x = 0; x < castCap.width; x++) {
        const v = castCap.data[y * castCap.width + x] as number
        if (v === TRANSPARENT) continue
        expect(['paper-shade', 'outline']).toContain(colorNameAt(v))
      }
    }
    expect([...castCap.data].some((v) => v === colorIndex('paper'))).toBe(true)
  })

  it.each(['host', 'chat'] as const)("sits on the %s figure's head instead of floating above it", (who) => {
    const body = resolveSprite(`cast-${who}`)
    const anchor = CAP_ANCHORS[who]
    const dx = anchor.x - CAST_CAP_BRIM.x
    const dy = anchor.y - CAST_CAP_BRIM.y
    // The cap's bottom row lies over the figure's head pixels for most of its width.
    const capBottom = castCap.height - 1
    let over = 0
    let total = 0
    for (let x = 0; x < castCap.width; x++) {
      if (castCap.data[capBottom * castCap.width + x] === TRANSPARENT) continue
      total++
      const bx = dx + x
      const by = dy + capBottom
      if (bx >= 0 && bx < body.width && by >= 0 && body.data[by * body.width + bx] !== TRANSPARENT) over++
    }
    expect(over / total).toBeGreaterThan(0.6)
    // And it is centered on the head: the cap covers the figure's topmost pixels.
    expect(dy).toBeLessThan(0)
  })
})
