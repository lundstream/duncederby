/** The painted reveal's beats: what is on the board at which moment, for every shape of round. */
import { describe, expect, it } from 'vitest'
import { verdictWords, saidAt } from './painted-reveal.ts'
import { BEATS, judgeRaises, LINES, lineFor, momentAt, timelineOf, worseThan80 } from './painted-timeline.ts'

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
const named = (places: Array<number | null>, ms: number) => [...at(places, ms).named].sort((a, b) => a - b)

describe('a race of eight', () => {
  const eight = [1, 2, 2, 4, 5, 6, 7, 8]

  it('shows the cuts alone, then the best boundary, then names from the back in at most three batches', () => {
    expect(at(eight, 0)).toMatchObject({ best: false, suspense: true, verdict: false, missing: false })
    expect(named(eight, 799)).toEqual([])
    expect(at(eight, 799).best).toBe(false)
    expect(at(eight, 800).best).toBe(true)
    expect(named(eight, 1599)).toEqual([])
    expect(at(eight, 1599).suspense).toBe(true)
    expect(named(eight, 1600)).toEqual([7, 8])
    expect(at(eight, 1600).suspense).toBe(false)
    expect(named(eight, 2100)).toEqual([5, 6, 7, 8])
    expect(named(eight, 2600)).toEqual([4, 5, 6, 7, 8])
  })

  it('names the two best places together, then rules 600 ms later, holds 1500 ms and shows the standings', () => {
    const t = timelineOf(round(eight))
    expect(t).toMatchObject({ race: true, finalAt: 3100, finalists: [1, 2], verdictAt: 3700, standingsAt: 5200 })
    expect(named(eight, 3099)).not.toContain(2)
    expect(named(eight, 3100)).toEqual([1, 2, 4, 5, 6, 7, 8])
    expect(at(eight, 3699).verdict).toBe(false)
    expect(at(eight, 3700).verdict).toBe(true)
    expect(at(eight, 5199).standings).toBe(false)
    expect(at(eight, 5200).standings).toBe(true)
  })

  it('never leaves a single unnamed place as the climax, whatever the places are', () => {
    for (const places of [[1, 2], [1, 2, 3], [1, 1, 3], [1, 2, 2], [1, 2, 3, 4], [1, 2, 3, 4, 5], eight, [1, 2, 3, 4, 5, 6, 7, 8], [1, 1, 3, 3, 5, null]]) {
      const t = timelineOf(round(places))
      const all = new Set(places.filter((p) => p !== null))
      expect(t.batches.length).toBeLessThanOrEqual(3)
      for (const b of t.batches) for (const p of b.places) expect(t.finalists).not.toContain(p)
      expect(new Set([...t.batches.flatMap((b) => b.places), ...t.finalists])).toEqual(all)
      expect(t.finalists).toHaveLength(2)
    }
  })

  it('goes straight to the joint comparison with only two places', () => {
    expect(timelineOf(round([1, 1, 3]))).toMatchObject({ batches: [], finalAt: 1600, verdictAt: 2200, standingsAt: 3700 })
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
      expect(t.race).toBe(false)
      for (const ms of [0, 100, 210, 900, 2999]) {
        expect(momentAt(t, ms, false)).toMatchObject({ suspense: false, verdict: true, missing: true, gavel: 0, glow: null, standings: false })
        expect(judgeRaises(round(places, [990, 30]), t, ms)).toBe(false)
      }
      expect(momentAt(t, BEATS.plain, false).standings).toBe(true)
    }
    expect(verdictWords(round([null, null])).verdict).toBe('0 entries · no points')
  })
})

describe('time', () => {
  const places = [1, 2, 3, null]

  it('is a function of age alone: the same age gives the same picture, in any order', () => {
    const ages = [0, 5000, 800, 1600, 300, 2600]
    const once = ages.map((ms) => JSON.stringify({ ...at(places, ms), named: named(places, ms) }))
    const again = [...ages].reverse().map((ms) => JSON.stringify({ ...at(places, ms), named: named(places, ms) }))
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
    const { verdictAt } = timelineOf(round(places))
    expect(at(places, verdictAt + 210).gavel).not.toBe(0)
    expect(at(places, verdictAt + BEATS.gavel).gavel).toBe(0)
  })
})

describe('the figures and the words', () => {
  it('raises the eyebrow for a cut strictly worse than 80/20, and only once the comparison is up', () => {
    expect(worseThan80({ left: 80, right: 20 })).toBe(false)
    expect(worseThan80({ left: 81, right: 19 })).toBe(true)
    expect(worseThan80({ left: 19, right: 81 })).toBe(true)
    expect(worseThan80({ left: 4001, right: 1000 })).toBe(true)
    const wild = round([1, 2, 3], [100, 900])
    const t = timelineOf(wild)
    expect(judgeRaises(wild, t, t.finalAt - 1)).toBe(false)
    expect(judgeRaises(wild, t, t.finalAt)).toBe(true)
    expect(judgeRaises(round([1, 2, 3]), t, t.finalAt)).toBe(false)
  })

  it('says nothing before it is on the board', () => {
    const r = round([1, 2, 3, 4])
    const t = timelineOf(r)
    const said = (ms: number) => saidAt(r, t, momentAt(t, ms, false))
    for (const ms of [0, 500, 799, 1200, 1599]) expect(said(ms)).not.toMatch(/P\d/)
    expect(said(0)).toBe('4 cuts on the cake.')
    expect(said(1600)).toBe('4. P4.')
    expect(said(2100)).toBe('3. P3.')
    expect(said(t.finalAt)).toBe('the final comparison. 1. P1; 2. P2.')
  })

  it('speaks one short line or none, the same for the same seed', () => {
    for (const by of ['presenter', 'judge'] as const) {
      const seen = new Set(Array.from({ length: 200 }, (_, seed) => lineFor(by, seed)))
      expect(seen.has(null)).toBe(true)
      expect(seen.size).toBe(new Set<string | null>(LINES[by]).size)
      expect(lineFor(by, 7)).toBe(lineFor(by, 7))
      for (const l of seen) expect(l?.length ?? 0).toBeLessThanOrEqual(36)
    }
  })
})
