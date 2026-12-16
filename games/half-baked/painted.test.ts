/**
 * The painted cake against the scored cake. The cells on each side of a projected line are counted
 * here from the rectangles that are drawn, never with `splitAt` or its prefix sums, and then
 * compared with it. The rendered pixels are checked in a real browser by scripts/verify-painted.ts.
 */
import { describe, expect, it } from 'vitest'
import { chooseScale } from '../../client/src/profile/pixel-stage.ts'
import { boardOf } from '../../client/src/studio/party-studio.ts'
import { bestCut, type Cake, cakeFromMask, generateCake, splitAt } from './cake.ts'
import {
  boundaryAtX,
  boundaryX,
  type CakeTransform,
  cakeTransform,
  discOnCake,
  edibleBox,
  edibleRuns,
  PLATE_MAX,
  placeOrnaments,
  plateRadii,
} from './painted-geometry.ts'
import { calledOut, calloutNames, cutGroups, outcomeWords, spreadLabels, summaryOf, tableOf } from './painted-reveal.ts'
import { offBy } from './party-split.ts'
import { judgeCut } from './scoring.ts'
import { cakeOn } from './studio.ts'

/** A hand-made cake with one-cell-wide spikes to the left, right, top and bottom, and a notch. */
function spiky(): Cake {
  const w = 30
  const h = 24
  const mask = new Uint8Array(w * h)
  for (let y = 8; y < 16; y++) for (let x = 8; x < 21; x++) mask[y * w + x] = 1
  for (let x = 1; x < 8; x++) mask[11 * w + x] = 1
  for (let x = 21; x < 29; x++) mask[9 * w + x] = 1
  for (let y = 2; y < 8; y++) mask[y * w + 12] = 1
  for (let y = 16; y < 23; y++) mask[y * w + 18] = 1
  for (let y = 8; y < 12; y++) mask[y * w + 15] = 0
  return cakeFromMask(7, mask, w, h)
}

const CAKES: Array<[string, Cake]> = [
  ...[1, 2, 3, 2846959161, 2830181542, 2813403923].map((s) => [`seed ${s}`, generateCake(s)] as [string, Cake]),
  ['thin protrusions', spiky()],
]

/** Cells left and right of a device x, from the drawn rectangles; a cell the line crosses would be a failure. */
function countAround(cake: Cake, t: CakeTransform, x: number): { left: number; right: number } {
  let left = 0
  let right = 0
  for (const r of edibleRuns(cake, t)) {
    for (let px = r.x; px < r.x + r.w; px += t.cell) {
      if (px + t.cell <= x) left++
      else if (px >= x) right++
      else throw new Error('the line crosses a cell')
    }
  }
  return { left, right }
}

/** The stage's scale at a viewport and device pixel ratio, as the page chooses it. */
const scaleAt = (w: number, h: number, dpr: number) => chooseScale({ width: 320, height: 180, availableWidth: w, availableHeight: h, devicePixelRatio: dpr })
const VIEWPORTS = [
  [1280, 720],
  [1366, 768],
  [1920, 1080],
] as const

describe('the painted cake shows what is scored', () => {
  for (const [name, cake] of CAKES) {
    it(`${name}: the cells beside every legal line are splitAt's, at device pixel ratios 1 and 2`, () => {
      for (const dpr of [1, 2]) {
        for (const [w, h] of VIEWPORTS) {
          const t = cakeOn(boardOf(scaleAt(w, h, dpr)), cake)
          expect([t.ox, t.oy, t.cell].every(Number.isInteger)).toBe(true)
          for (let b = 0; b <= cake.width; b++) {
            const x = boundaryX(t, b)
            const seen = countAround(cake, t, x)
            const scored = splitAt(cake, b)
            if (seen.left !== scored.left || seen.right !== scored.right) expect({ b, ...seen }).toEqual({ b, ...scored })
            if (boundaryAtX(t, cake.width, x) !== b) expect(boundaryAtX(t, cake.width, x)).toBe(b)
          }
        }
      }
    })
  }

  it('covers zero, full width and the best cut', () => {
    for (const [, cake] of CAKES) {
      const t = cakeTransform(cake, 500, 400, 6)
      expect(countAround(cake, t, boundaryX(t, 0))).toEqual({ left: 0, right: cake.area })
      expect(countAround(cake, t, boundaryX(t, cake.width))).toEqual({ left: cake.area, right: 0 })
      const best = bestCut(cake).cut
      expect(countAround(cake, t, boundaryX(t, best))).toEqual(splitAt(cake, best))
    }
  })

  it('maps any point back to the nearest boundary, and keeps it on the cake', () => {
    const t: CakeTransform = { ox: 100, oy: 50, cell: 6 }
    expect(boundaryAtX(t, 80, 102.9)).toBe(0)
    expect(boundaryAtX(t, 80, 103.1)).toBe(1)
    expect(boundaryAtX(t, 80, -50)).toBe(0)
    expect(boundaryAtX(t, 80, 5000)).toBe(80)
  })

  it('keeps two cuts with the same rounded percentages apart when their raw results differ', () => {
    let found = 0
    for (const [, cake] of CAKES.slice(0, 6)) {
      const t = cakeTransform(cake, 500, 400, 6)
      for (let a = 0; a < cake.width && found < 5; a++) {
        const l = splitAt(cake, a)
        const r = splitAt(cake, a + 1)
        if (judgeCut(l.left, l.right).headline !== judgeCut(r.left, r.right).headline || offBy(l) === offBy(r)) continue
        found++
        expect(boundaryX(t, a + 1) - boundaryX(t, a)).toBe(6)
        const rows = [
          { label: 'A', entry: { position: a, ...l }, place: offBy(l) < offBy(r) ? 1 : 2, points: '1' },
          { label: 'B', entry: { position: a + 1, ...r }, place: offBy(l) < offBy(r) ? 2 : 1, points: '0' },
        ].sort((x, y) => x.place - y.place)
        expect(cutGroups(rows)).toHaveLength(2)
        // The words never make the two look equally far from half.
        const show = { optimum: { position: a, ...l }, spread: [] }
        const [closest, furthest] = summaryOf({ rows, show, counted: true, entries: 2, minEntries: 1 }, 'No cut').lines.map((x) => {
          const [left, right] = [...x.text.matchAll(/([\d.]+)%/g)].map((m) => Number(m[1])) as [number, number]
          return Math.abs(left - right)
        }) as [number, number]
        expect(closest).toBeLessThan(furthest)
      }
    }
    expect(found).toBeGreaterThan(0)
  })

  it("is at least as large as on today's pixel stage, in CSS pixels, at every viewport", () => {
    for (const dpr of [1, 2]) {
      for (const [w, h] of VIEWPORTS) {
        const choice = scaleAt(w, h, dpr)
        for (const [, cake] of CAKES) {
          const box = edibleBox(cake, cakeOn(boardOf(choice), cake))
          expect(box.w / dpr).toBeGreaterThanOrEqual(cake.width * choice.cssScale)
          expect(box.h / dpr).toBeGreaterThanOrEqual(cake.height * choice.cssScale)
        }
      }
    }
  })
})

describe('the plate and the decoration', () => {
  const many = Array.from({ length: 400 }, (_, i) => generateCake(i * 7919 + 1))

  it('keep to their place: the plate holds every cell, stays on the board and clear of the names', () => {
    for (const cake of many) {
      const { a, b } = plateRadii(cake)
      expect(a).toBeLessThanOrEqual(PLATE_MAX.a)
      expect(b).toBeLessThanOrEqual(PLATE_MAX.b)
      for (let y = 0; y < cake.height; y++) {
        for (let x = 0; x < cake.width; x++) {
          if (cake.mask[y * cake.width + x] !== 1) continue
          const dx = Math.max(Math.abs(x - cake.width / 2), Math.abs(x + 1 - cake.width / 2)) / a
          const dy = Math.max(Math.abs(y - cake.height / 2), Math.abs(y + 1 - cake.height / 2)) / b
          if (dx * dx + dy * dy > 1) throw new Error(`seed ${cake.seed}: a cell hangs over the plate`)
        }
      }
    }
    const board = boardOf(scaleAt(1920, 1080, 1))
    const cx = (board.x + board.aside.x) / 2
    expect(cx - PLATE_MAX.a * board.cell).toBeGreaterThanOrEqual(board.x)
    expect(cx + PLATE_MAX.a * board.cell).toBeLessThan(board.aside.x)
    expect(PLATE_MAX.b * 2 * board.cell).toBeLessThanOrEqual(board.h)
  })

  it('lie on cake cells only, and are left out where they do not fit', () => {
    for (const cake of [...many.slice(0, 120), spiky()]) {
      const { rosettes, berries } = placeOrnaments(cake)
      for (const o of [...rosettes, ...berries]) expect(discOnCake(cake, o.x, o.y, o.r)).toBe(true)
    }
    expect(placeOrnaments(spiky()).berries).toEqual([])
  })

  it('come from their own random sequence: placing them changes neither the cake nor the next placement', () => {
    const before = generateCake(4242)
    const first = placeOrnaments(before)
    const after = generateCake(4242)
    expect([...after.mask]).toEqual([...before.mask])
    expect(placeOrnaments(after)).toEqual(first)
  })
})

describe('the released round in words and labels', () => {
  type Row = { label: string; entry: { position: number; left: number; right: number } | null; place: number | null; points: string }
  const row = (label: string, position: number, left: number, right: number, place: number | null, points: string): Row => ({
    label,
    entry: place === null ? null : { position, left, right },
    place,
    points,
  })
  const summary = (rows: Row[], o: { best?: [number, number]; counted?: boolean; minEntries?: number } = {}) => {
    const [left, right] = o.best ?? [4950, 5050]
    const entries = rows.filter((r) => r.place !== null).length
    return summaryOf(
      { rows, show: { optimum: { position: 40, left, right }, spread: [] }, counted: o.counted ?? entries > 0, entries, minEntries: o.minEntries ?? 1 },
      'No cut',
    )
  }
  const texts = (rows: Row[], o?: Parameters<typeof summary>[1]) => summary(rows, o).lines.map((l) => l.text)

  it('puts identical cuts on one line with their names together, and keeps two lines of one place apart', () => {
    const rows = [row('Ann', 40, 500, 510, 1, '3'), row('Bo', 44, 520, 490, 2, '1.5'), row('Cy', 44, 520, 490, 2, '1.5'), row('Di', 36, 490, 520, 2, '1.5')]
    expect(cutGroups(rows).map((g) => [g.position, g.place, g.names])).toEqual([
      [36, 2, ['Di']],
      [40, 1, ['Ann']],
      [44, 2, ['Bo', 'Cy']],
    ])
    // One place, two sides of the cake: one batch, from left to right.
    expect(calloutNames(calledOut(cutGroups(rows), { calling: new Set([2]) })).names).toEqual([
      { line: 0, name: 'Di' },
      { line: 1, name: 'Bo' },
      { line: 1, name: 'Cy' },
    ])
  })

  it('calls out at most eight lines of names and counts the rest', () => {
    const crowd = Array.from({ length: 12 }, (_, i) => row(`P${i}`, 10 + i, 400 + i, 600 - i, 1, '1'))
    const { names, more } = calloutNames(cutGroups(crowd))
    expect([names.length, more]).toEqual([7, 5])
  })

  it('never makes a line of a missing entry', () => {
    expect(cutGroups([row('Ann', 40, 500, 510, 1, '2'), row('Bo', 0, 0, 0, null, '0')])).toHaveLength(1)
  })

  it('says who was closest and who was furthest, with their splits', () => {
    const mia = row('Mia', 41, 4960, 5040, 1, '2')
    const bo = row('Bo', 44, 5300, 4700, 2, '1')
    const sam = row('Sam', 20, 3120, 6880, 3, '0')
    expect(texts([mia, bo, sam])).toEqual(['Closest this round · Mia 49.6% / 50.4%', 'Furthest · Sam 31.2% / 68.8%'])
    expect(summary([mia, bo, sam])).toMatchObject({ reference: 'Best cut 49.5% / 50.5%', closest: 1, furthest: 3 })
  })

  it('counts shared extremes instead of picking one, on one side or on both', () => {
    const rows = [
      row('A', 38, 4900, 5100, 1, '4'),
      row('B', 42, 5100, 4900, 1, '4'),
      row('C', 42, 5100, 4900, 1, '4'),
      row('D', 20, 3000, 7000, 4, '0.5'),
      row('E', 60, 7000, 3000, 4, '0.5'),
    ]
    expect(texts(rows)).toEqual(['Joint closest · 3 players', 'Joint furthest · 2 players'])
  })

  it('has no furthest when all are tied, with one cut or with none', () => {
    const tied = [row('Ann', 38, 4900, 5100, 1, '0.5'), row('Bo', 42, 5100, 4900, 1, '0.5')]
    expect(texts(tied)).toEqual(['All cuts tied'])
    expect(summary(tied).furthest).toBeNull()
    expect(texts([row('Mia', 38, 4960, 5040, 1, '1')])).toEqual(['Only cut · Mia 49.6% / 50.4%'])
    expect(summary([row('Mia', 38, 4960, 5040, 1, '1')]).furthest).toBeNull()
    expect(texts([row('Ann', 0, 0, 0, null, '0'), row('Bo', 0, 0, 0, null, '0')])).toEqual(['No cuts this round'])
    expect(summary([row('Ann', 0, 0, 0, null, '0')])).toMatchObject({ closest: null, furthest: null })
  })

  it('keeps missing entries out of the race and names them apart, never as a cut', () => {
    const rows = [row('Ann', 41, 4960, 5040, 1, '3'), row('Bo', 44, 5300, 4700, 2, '2'), row('Cy', 0, 0, 0, null, '0'), row('Di', 0, 0, 0, null, '0')]
    expect(texts(rows)).toEqual(['Closest this round · Ann 49.6% / 50.4%', 'Furthest · Bo 53.0% / 47.0%', 'No cut · Cy and Di'])
    const many = [...rows, ...['E', 'F'].map((n) => row(n, 0, 0, 0, null, '0'))]
    expect(texts(many).at(-1)).toBe('No cut · 4 players')
    expect(texts(rows).join()).not.toMatch(/\b0\.0%/)
  })

  it('respects a round that did not count', () => {
    expect(texts([row('Ann', 41, 4960, 5040, 1, '0')], { counted: false, minEntries: 2 })).toEqual(['1 entry · no points', 'The round needs 2.'])
    expect(summary([row('Ann', 41, 4960, 5040, 1, '0')], { counted: false, minEntries: 2 }).closest).toBeNull()
  })

  it('writes all splits of the round with the same decimals, as many as tell the ranks apart', () => {
    const rows = [row('Ann', 41, 4962, 5038, 1, '1'), row('Bo', 44, 5042, 4958, 2, '0')]
    expect(texts(rows)).toEqual(['Closest this round · Ann 49.62% / 50.38%', 'Furthest · Bo 50.42% / 49.58%'])
    expect(summary(rows, { best: [4990, 5010] }).reference).toBe('Best cut 49.90% / 50.10%')
  })

  it('reads the settled outcome out in one go: the summary, then the table as it stands', () => {
    const rows = [row('Ann', 41, 4960, 5040, 1, '2'), row('Bo', 44, 5300, 4700, 2, '1'), row('Cy', 0, 0, 0, null, '0')]
    const standings = [
      { label: 'Bo', total: '4', place: 1 },
      { label: 'Ann', total: '3.5', place: 2 },
      { label: 'Cy', total: '0', place: 3 },
    ]
    const words = outcomeWords(summary(rows), tableOf({ rows, standings, counted: true }))
    expect(words).toBe(
      'Closest this round · Ann 49.6% / 50.4%. Furthest · Bo 53.0% / 47.0%. No cut · Cy. Overall: 1st Bo +1, total 4; 2nd Ann +2, total 3.5; 3rd Cy no entry, total 0.',
    )
    // Labels that cannot be told apart: the official standings alone, nobody's points guessed.
    const twins = rows.map((r) => ({ ...r, label: r.label === 'Cy' ? 'Bo' : r.label }))
    const alone = outcomeWords(
      summary(twins),
      tableOf({ rows: twins, standings: standings.map((s) => ({ ...s, label: s.label === 'Cy' ? 'Bo' : s.label })), counted: true }),
    )
    expect(alone).toContain('Overall: 1st Bo, total 4; 2nd Ann, total 3.5; 3rd Bo, total 0.')
    expect(alone).not.toContain('+')
  })

  it('lists at most eight players and counts the others', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(`P${i}`, 10 + i, 400 + i, 600 - i, i + 1, String(11 - i)))
    const standings = rows.map((r, i) => ({ label: r.label, total: r.points, place: i + 1 }))
    const table = tableOf({ rows, standings, counted: true })
    expect([table.rows.length, table.more]).toEqual([7, 5])
    expect(tableOf({ rows: rows.slice(0, 8), standings: standings.slice(0, 8), counted: true })).toMatchObject({ more: 0, joined: true })
  })

  it('moves labels apart without overlap, in order and inside the area, and never the marks', () => {
    const marks = [500, 502, 503, 700, 701]
    const widths = [40, 80, 40, 40, 40]
    const at = spreadLabels(marks, widths, 5, 300, 900)
    for (let i = 1; i < at.length; i++) {
      const gap = (at[i] as number) - (at[i - 1] as number) - ((widths[i] as number) + (widths[i - 1] as number)) / 2
      expect(gap).toBeGreaterThanOrEqual(5 - 1e-9)
    }
    expect(spreadLabels([310, 312], [60, 60], 5, 300, 900)[0]).toBeGreaterThanOrEqual(330)
    expect(spreadLabels([890, 892], [60, 60], 5, 300, 900)[1]).toBeLessThanOrEqual(870)
    expect(spreadLabels([400, 600], [40, 40], 5, 300, 900)).toEqual([400, 600])
  })
})
