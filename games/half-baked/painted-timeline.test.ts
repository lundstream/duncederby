/** The painted reveal's beats: what is on the board at which moment, for every shape of round. */
import { describe, expect, it } from 'vitest'
import { SETTLED_MS } from '../../client/src/studio/look.ts'
import { saidAt, worseThan80 } from './painted-reveal.ts'
import { AFTER_VERDICT, judgeRaises, LINES, lineFor, momentAt, timelineOf } from './painted-timeline.ts'

/** Rows with the given places (null: no entry); every place has its own line unless told otherwise. */
const rows = (places: Array<number | null>, split: [number, number] = [500, 520]) =>
  places.map((place, i) => ({
    label: `P${i + 1}`,
    entry: place === null ? null : { position: 40 + place, left: split[0] + place, right: split[1] - place },
    place,
    points: '1',
  }))
const round = (places: Array<number | null>, split?: [number, number]) => ({
  rows: rows(places, split),
  counted: places.some((p) => p !== null),
  entries: places.filter((p) => p !== null).length,
  minEntries: 1,
})
const at = (places: Array<number | null>, ms: number, reduced = false) => momentAt(timelineOf(round(places)), ms, reduced)
const calling = (places: Array<number | null>, ms: number) => [...at(places, ms).calling].sort((a, b) => a - b)

const SHAPES: Array<Array<number | null>> = [
  [1, 2],
  [1, 2, 3],
  [1, 1, 3],
  [1, 2, 2],
  [1, 2, 3, 4],
  [1, 2, 3, 4, 5],
  [1, 2, 2, 4, 5, 6, 7, 8],
  [1, 2, 3, 4, 5, 6, 7, 8],
  [1, 1, 3, 3, 5, null],
]

describe('a race of eight', () => {
  const eight = [1, 2, 2, 4, 5, 6, 7, 8]

  it('shows the cuts alone, then the best boundary, then one batch of names after the other, from the back', () => {
    expect(at(eight, 0)).toMatchObject({ best: false, suspense: true, verdict: false })
    expect(calling(eight, 799)).toEqual([])
    expect(at(eight, 799).best).toBe(false)
    expect(at(eight, 800).best).toBe(true)
    expect(calling(eight, 1599)).toEqual([])
    expect(at(eight, 1599).suspense).toBe(true)
    expect(calling(eight, 1600)).toEqual([7, 8])
    expect(at(eight, 1600).suspense).toBe(false)
    expect(calling(eight, 2099)).toEqual([7, 8])
    // Only the current batch is on the board: the one before it is gone.
    expect(calling(eight, 2100)).toEqual([5, 6])
    expect(calling(eight, 2600)).toEqual([4])
  })

  it('calls the two best places together and rules 600 ms later; the verdict is the last beat', () => {
    const t = timelineOf(round(eight))
    expect(t).toMatchObject({ race: true, finalAt: 3100, finalists: [1, 2], verdictAt: 3700, settledAt: 3700 + AFTER_VERDICT.gavel })
    expect(calling(eight, 3099)).toEqual([4])
    expect(calling(eight, 3100)).toEqual([1, 2])
    expect(at(eight, 3699).verdict).toBe(false)
    expect(at(eight, 3700)).toMatchObject({ verdict: true, best: true })
    expect(calling(eight, 3700)).toEqual([])
    const settled = JSON.stringify(at(eight, t.settledAt))
    for (const ms of [5200, 13_700, 63_700, 3_600_000]) expect(JSON.stringify(at(eight, ms))).toBe(settled)
  })

  it('never leaves a single unnamed place as the climax, whatever the places are', () => {
    for (const places of SHAPES) {
      const t = timelineOf(round(places))
      const all = new Set(places.filter((p) => p !== null))
      expect(t.batches.length).toBeLessThanOrEqual(3)
      for (const b of t.batches) for (const p of b.places) expect(t.finalists).not.toContain(p)
      expect(new Set([...t.batches.flatMap((b) => b.places), ...t.finalists])).toEqual(all)
      expect(t.finalists).toHaveLength(2)
      // From the back: every batch is worse than the next one.
      for (let i = 1; i < t.batches.length; i++)
        expect(Math.min(...(t.batches[i - 1]?.places ?? []))).toBeGreaterThan(Math.max(...(t.batches[i]?.places ?? [])))
    }
  })

  it('goes straight to the joint comparison with only two places', () => {
    expect(timelineOf(round([1, 1, 3]))).toMatchObject({ batches: [], finalAt: 1600, verdictAt: 2200, settledAt: 2620 })
  })

  it('is no longer for a room of forty than for eight players', () => {
    const forty = Array.from({ length: 40 }, (_, i) => i + 1)
    expect(timelineOf(round(forty))).toMatchObject({ finalAt: 3100, verdictAt: 3700 })
  })

  it('settles before the age that is given to a page which missed it', () => {
    for (const places of SHAPES) expect(timelineOf(round(places)).settledAt).toBeLessThan(SETTLED_MS)
  })
})

describe('rounds without a race show their result at once', () => {
  it('all tied, one valid, nobody: no suspense, no gavel, the verdict from the start', () => {
    for (const places of [
      [1, 1, 1],
      [1, null, null],
      [null, null],
    ]) {
      const t = timelineOf(round(places))
      expect(t).toMatchObject({ race: false, verdictAt: 0, settledAt: 0 })
      for (const ms of [0, 100, 210, 900, 2999, 60_000]) {
        expect(momentAt(t, ms, false)).toMatchObject({ suspense: false, verdict: true, gavel: 0, glow: null })
        expect(momentAt(t, ms, false).calling.size).toBe(0)
        expect(judgeRaises(round(places, [990, 30]), t, ms)).toBe(false)
      }
    }
  })
})

describe('time', () => {
  const places = [1, 2, 3, null]

  it('is a function of age alone: the same age gives the same picture, in any order', () => {
    const ages = [0, 5000, 800, 1600, 300, 2600]
    const once = ages.map((ms) => JSON.stringify({ ...at(places, ms), calling: calling(places, ms) }))
    const again = [...ages].reverse().map((ms) => JSON.stringify({ ...at(places, ms), calling: calling(places, ms) }))
    expect(again.reverse()).toEqual(once)
  })

  it('gives reduced motion the same beats without the glow and the gavel', () => {
    for (let ms = 0; ms < 6000; ms += 20) {
      const full = at(places, ms)
      const calm = at(places, ms, true)
      expect({ ...calm, glow: null, gavel: 0 }).toEqual({ ...full, glow: null, gavel: 0 })
      expect(calm.glow).toBeNull()
      expect(calm.gavel).toBe(0)
    }
    const { verdictAt, settledAt } = timelineOf(round(places))
    expect(at(places, verdictAt + 210).gavel).not.toBe(0)
    expect(at(places, settledAt).gavel).toBe(0)
  })

  it('strikes the gavel once', () => {
    const { verdictAt } = timelineOf(round(places))
    const moving = Array.from({ length: 1000 }, (_, i) => at(places, i * 10).gavel !== 0)
    const starts = moving.filter((m, i) => m && !moving[i - 1]).length
    expect(starts).toBe(1)
    expect(moving.indexOf(true) * 10).toBeGreaterThan(verdictAt)
  })
})

describe('the figures and the words', () => {
  it('raises the eyebrow for a cut strictly worse than 80/20, and never before the verdict', () => {
    expect(worseThan80({ left: 80, right: 20 })).toBe(false)
    expect(worseThan80({ left: 81, right: 19 })).toBe(true)
    expect(worseThan80({ left: 19, right: 81 })).toBe(true)
    expect(worseThan80({ left: 4001, right: 1000 })).toBe(true)
    const wild = round([1, 2, 3], [100, 900])
    const t = timelineOf(wild)
    expect(judgeRaises(wild, t, t.verdictAt - 1)).toBe(false)
    expect(judgeRaises(wild, t, t.verdictAt)).toBe(true)
    expect(judgeRaises(round([1, 2, 3]), t, t.verdictAt)).toBe(false)
  })

  it('says nothing before it is on the board, and no place, point or order with the names', () => {
    const r = round([1, 2, 3, 4])
    const t = timelineOf(r)
    const said = (ms: number) => saidAt(r, t, momentAt(t, ms, false))
    for (const ms of [0, 500, 799, 1200, 1599]) expect(said(ms)).not.toMatch(/P\d/)
    expect(said(0)).toBe('4 cuts on the cake.')
    expect(said(1600)).toBe('the cuts of P4.')
    expect(said(2100)).toBe('the cuts of P3.')
    expect(said(t.finalAt)).toBe('the final comparison, P1 and P2.')
    // The names come in the order of their lines, so the winner is not always first.
    const turned = { ...r, rows: r.rows.map((x) => ({ ...x, entry: x.entry && { ...x.entry, position: 90 - x.entry.position } })) }
    expect(saidAt(turned, t, momentAt(t, t.finalAt, false))).toBe('the final comparison, P2 and P1.')
    for (let ms = 0; ms < t.verdictAt; ms += 50) expect(said(ms)).not.toMatch(/\+\d|total|1st|2nd|losest|urthest/)
  })

  it('speaks one short line or none, the same for the same seed', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, seed) => lineFor(seed)))
    expect(seen.has(null)).toBe(true)
    expect(seen.size).toBe(new Set<string | null>(LINES).size)
    expect(lineFor(7)).toBe(lineFor(7))
    for (const l of seen) expect(l?.length ?? 0).toBeLessThanOrEqual(36)
  })
})
