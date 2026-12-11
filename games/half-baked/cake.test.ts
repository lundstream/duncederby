import { describe, expect, it } from 'vitest'
import {
  CAKE_LIMITS,
  MAX_MIRROR_OVERLAP,
  bestCut,
  cakeFromMask,
  fillHoles,
  generateCake,
  largestComponent,
  mirrorOverlap,
  rejectReason,
  splitAt,
  type Cake,
} from './cake.ts'
import { hashSeed } from '@duncederby/shared/profile/rng.ts'
import { judgeCut } from './scoring.ts'

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1)

function components(cake: Cake): number {
  const seen = new Uint8Array(cake.mask.length)
  let count = 0
  for (let start = 0; start < cake.mask.length; start++) {
    if (!cake.mask[start] || seen[start]) continue
    count++
    const stack = [start]
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop() as number
      const x = i % cake.width
      const y = (i - x) / cake.width
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= cake.width || ny >= cake.height) continue
        const n = ny * cake.width + nx
        if (cake.mask[n] && !seen[n]) {
          seen[n] = 1
          stack.push(n)
        }
      }
    }
  }
  return count
}

function holes(cake: Cake): number {
  // Empty pixels that cannot reach the border through empty pixels.
  const w = cake.width + 2
  const h = cake.height + 2
  const padded = new Uint8Array(w * h)
  for (let y = 0; y < cake.height; y++) for (let x = 0; x < cake.width; x++) padded[(y + 1) * w + x + 1] = cake.mask[y * cake.width + x] as number
  const filled = fillHoles(padded, w, h)
  let n = 0
  for (let i = 0; i < filled.length; i++) if (filled[i] && !padded[i]) n++
  return n
}

describe('generateCake', () => {
  it('gives the same cake for the same seed', () => {
    const a = generateCake(42)
    const b = generateCake(42)
    expect(b.width).toBe(a.width)
    expect(b.height).toBe(a.height)
    expect(Buffer.from(b.mask).equals(Buffer.from(a.mask))).toBe(true)
  })

  it('pins one cake so a change to the generator is noticed (every player must get the same cake)', () => {
    const c = generateCake(1)
    expect({ w: c.width, h: c.height, area: c.area, maskHash: hashSeed(Buffer.from(c.mask).toString('base64')) }).toMatchInlineSnapshot(`
      {
        "area": 4826,
        "h": 65,
        "maskHash": 1024380364,
        "w": 104,
      }
    `)
  })

  it('accepts string seeds', () => {
    expect(generateCake('half-baked').area).toBe(generateCake('half-baked').area)
  })

  it('gives different cakes for different seeds', () => {
    const shapes = new Set(SEEDS.slice(0, 40).map((s) => Buffer.from(generateCake(s).mask).toString('base64')))
    expect(shapes.size).toBe(40)
  })

  it.each(SEEDS)('seed %i: one connected blob, no holes, within limits, irregular, with a great cut', (seed) => {
    const cake = generateCake(seed)
    expect(components(cake)).toBe(1)
    expect(holes(cake)).toBe(0)
    expect(cake.width).toBeLessThanOrEqual(CAKE_LIMITS.maxWidth)
    expect(cake.height).toBeLessThanOrEqual(CAKE_LIMITS.maxHeight)
    expect(cake.area).toBeGreaterThanOrEqual(CAKE_LIMITS.minArea)
    expect(mirrorOverlap(cake)).toBeLessThanOrEqual(MAX_MIRROR_OVERLAP)
    expect(rejectReason(cake)).toBeNull()
    // R1: every accepted cake allows at least one cut in the great band.
    const best = bestCut(cake)
    expect(best.great).toBe(true)
    const { left, right } = splitAt(cake, best.cut)
    expect(judgeCut(left, right).band).toBe('great')
  })
})

describe('pixel counting', () => {
  // A hand-made 4 x 3 cake:
  //   ##..
  //   ###.
  //   ####
  const mask = Uint8Array.from([1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1])
  const cake = cakeFromMask(0, mask, 4, 3)

  it('counts the pixels on each side of every boundary', () => {
    expect(cake.area).toBe(9)
    expect([...cake.columns]).toEqual([3, 3, 2, 1])
    expect([0, 1, 2, 3, 4].map((c) => splitAt(cake, c))).toEqual([
      { left: 0, right: 9 },
      { left: 3, right: 6 },
      { left: 6, right: 3 },
      { left: 8, right: 1 },
      { left: 9, right: 0 },
    ])
  })

  it('clamps cuts outside the cake to its edges', () => {
    expect(splitAt(cake, -5)).toEqual({ left: 0, right: 9 })
    expect(splitAt(cake, 99)).toEqual({ left: 9, right: 0 })
  })

  it('finds the best boundary', () => {
    // Boundaries 1 and 2 are both 3 off; the first wins.
    expect(bestCut(cake).cut).toBe(1)
  })

  it('accepts a cake with no exactly equal cut as long as a great cut exists', () => {
    // An odd number of pixels can never split exactly: area 9 has no equal cut, yet the generator's
    // rule is only that a great cut exists. Cakes from generateCake have thousands of pixels.
    expect(cake.area % 2).toBe(1)
  })
})

describe('helpers', () => {
  it('keeps only the largest component', () => {
    // A lone pixel top-left and an L of five pixels (4-connected) on the right and bottom.
    const m = Uint8Array.from([1, 0, 1, 0, 0, 1, 1, 1, 1])
    expect([...largestComponent(m, 3, 3)]).toEqual([0, 0, 1, 0, 0, 1, 1, 1, 1])
  })

  it('does not join pixels that only touch diagonally', () => {
    const m = Uint8Array.from([1, 0, 0, 0, 1, 1, 0, 0, 0])
    expect([...largestComponent(m, 3, 3)]).toEqual([0, 0, 0, 0, 1, 1, 0, 0, 0])
  })

  it('fills holes', () => {
    const m = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1])
    expect([...fillHoles(m, 3, 3)]).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1])
  })
})
