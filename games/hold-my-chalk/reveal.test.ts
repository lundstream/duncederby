/**
 * The painted reveal of Hold My Chalk from released data: its beats in the studio's shared rhythm, where
 * every chalk is at any moment, reduced motion at the same beats, a late page past every beat, the round in
 * words with the brief's headlines, and lanes that say nothing about the result.
 */
import { describe, expect, it } from 'vitest'
import { SETTLED_MS } from '../../client/src/studio/look.ts'
import { BOOKS_MS, DROP_MS, longestReveal, PAUSE_MS, ROLL_AT, rollShownMs, SPEED, TRANSITION_MS } from './beats.ts'
import { type Desk, generateDesk, LIMITS, plainDesk, stopAt } from './desk.ts'
import {
  ALL_FELL_LINE,
  chalkAt,
  closeUpOf,
  everyoneFell,
  judgeRaises,
  lanesOf,
  LINES,
  lineFor,
  momentAt,
  saidAt,
  stopGroups,
  summaryOf,
  timelineOf,
} from './reveal.ts'
import type { StopView } from './view.ts'

const desk = generateDesk(77)
const stop = (ms: number): StopView => ({ elapsedMs: ms, ...stopAt(desk, ms) })
type Row = { label: string; entry: StopView | null; place: number | null; points: string }
const row = (label: string, ms: number | null, place: number | null): Row => ({ label, entry: ms === null ? null : stop(ms), place, points: '1' })
const round = (rows: Row[], counted = true) => ({ rows, counted, entries: rows.filter((r) => r.entry).length, minEntries: 1 })

describe('the beats of the painted reveal', () => {
  it('slides the books away, rolls for the desk, pauses, names in batches, then the verdict and the gavel', () => {
    const r = round([row('Sam', desk.edgeMs - 40, 1), row('Lee', desk.edgeMs - 900, 2), row('Kim', desk.edgeMs + 90, 3), row('Bo', desk.edgeMs + 400, 4)])
    const t = timelineOf(r, desk)
    expect(t.race).toBe(true)
    expect(t.rollEnd).toBe(ROLL_AT + rollShownMs(desk.edgeMs))
    expect(t.batches[0]?.at).toBe(t.rollEnd + PAUSE_MS)
    expect(t.batches.map((b) => b.places)).toEqual([[4], [3]])
    expect(t.finalists).toEqual([1, 2])
    expect(momentAt(t, desk, 0, false)).toMatchObject({ books: 0, rolled: 0, verdict: false, suspense: false })
    expect(momentAt(t, desk, BOOKS_MS, false).books).toBe(1)
    expect(momentAt(t, desk, ROLL_AT + 1000, false).rolled).toBe(1000 * SPEED)
    expect(momentAt(t, desk, t.rollEnd + 10, false)).toMatchObject({ suspense: true, rolled: desk.edgeMs + DROP_MS })
    expect([...momentAt(t, desk, t.batches[0]?.at as number, false).calling]).toEqual([4])
    expect([...momentAt(t, desk, t.finalAt, false).calling]).toEqual([1, 2])
    expect(momentAt(t, desk, t.verdictAt, false).verdict).toBe(true)
    expect(momentAt(t, desk, t.verdictAt + 100, false).gavel).not.toBe(0)
    expect(momentAt(t, desk, t.settledAt, false).gavel).toBe(0)
  })

  it('takes the same time in every room for the same desk, whatever anyone pressed', () => {
    const early = timelineOf(round([row('A', 500, 2), row('B', 700, 1)]), desk)
    const late = timelineOf(round([row('A', desk.edgeMs + 3000, 2), row('B', desk.edgeMs - 1, 1)]), desk)
    expect(early.rollEnd).toBe(late.rollEnd)
    expect(early.verdictAt).toBe(late.verdictAt)
  })

  it('shows the same information at the same beats with reduced motion, as still pictures', () => {
    const r = round([row('Sam', desk.edgeMs - 40, 1), row('Lee', desk.edgeMs + 60, 2)])
    const t = timelineOf(r, desk)
    for (const age of [0, BOOKS_MS - 1, ROLL_AT, ROLL_AT + 1500, t.rollEnd - 1, t.rollEnd, t.verdictAt, t.settledAt + 1000]) {
      const still = momentAt(t, desk, age, true)
      const moving = momentAt(t, desk, age, false)
      expect([age, still.verdict, [...still.calling], still.suspense]).toEqual([age, moving.verdict, [...moving.calling], moving.suspense])
      expect([0, 1]).toContain(still.books)
      expect(still.gavel).toBe(0)
      // The chalks stand at the start until the roll is over, then where they stopped.
      expect(still.rolled).toBe(age >= t.rollEnd ? desk.edgeMs + DROP_MS : 0)
    }
  })

  it('settles before the age a late page is given, for the longest desks', () => {
    let longest: Desk = desk
    for (let s = 1; s <= 2000; s++) {
      const d = generateDesk(s)
      if (d.edgeMs > longest.edgeMs) longest = d
    }
    expect(longest.edgeMs).toBeLessThanOrEqual(LIMITS.maxRollMs)
    const rows = Array.from({ length: 10 }, (_, i) => ({
      label: `P${i}`,
      entry: { elapsedMs: 1000 + i, ...stopAt(longest, 1000 + i * 300) },
      place: i + 1,
      points: '1',
    }))
    const t = timelineOf(round(rows), longest)
    expect(t.settledAt).toBeLessThan(SETTLED_MS)
    // The slowest possible desk, not just the slowest seed found.
    const slow = timelineOf(round(rows), { ...plainDesk(1), edgeMs: LIMITS.maxRollMs })
    expect(slow.settledAt).toBeLessThan(SETTLED_MS)
  })

  it('has no names or gavel without a race, and nothing to roll without a stop', () => {
    const one = timelineOf(round([row('Sam', 3000, 1), row('Kim', null, null)]), desk)
    expect(one).toMatchObject({ race: false, batches: [], verdictAt: one.rollEnd })
    const none = timelineOf(round([row('Sam', null, null)]), desk)
    expect(none).toMatchObject({ race: false, rolls: false, verdictAt: BOOKS_MS })
    expect(momentAt(none, desk, 5000, false).rolled).toBe(0)
  })
})

describe('where a chalk is', () => {
  it('rolls with the desk and stops where its player stopped it', () => {
    const s = stop(desk.edgeMs - 500)
    expect(chalkAt(desk, s, 0)).toEqual({ mm: 0, drop: 0, still: false })
    expect(chalkAt(desk, s, 1234).mm).toBe(stop(1234).positionMm)
    expect(chalkAt(desk, s, desk.edgeMs + 100)).toEqual({ mm: s.positionMm, drop: 0, still: true })
  })

  it('rolls a fall to the edge, then drops it to land as far out as it went over', () => {
    const s = stop(desk.edgeMs + 250)
    expect(s.fell).toBe(true)
    expect(chalkAt(desk, s, desk.edgeMs - 1).drop).toBe(0)
    const mid = chalkAt(desk, s, desk.edgeMs + DROP_MS / 2)
    expect(mid.drop).toBeGreaterThan(0)
    expect(mid.drop).toBeLessThan(1)
    expect(chalkAt(desk, s, desk.edgeMs + DROP_MS)).toEqual({ mm: s.positionMm, drop: 1, still: true })
  })
})

describe('the round in words', () => {
  it('names the closest and the furthest on the desk, and counts the falls', () => {
    const r = round([
      row('Sam', desk.edgeMs - 30, 1),
      row('Lee', 600, 3),
      row('Kim', desk.edgeMs - 400, 2),
      row('Bo', desk.edgeMs + 80, 4),
      row('Al', desk.edgeMs + 300, 5),
      row('Cy', null, null),
    ])
    const s = summaryOf(r, 'No stop')
    const sam = r.rows[0]?.entry as StopView
    const lee = r.rows[1]?.entry as StopView
    expect(s.lines).toEqual([
      { kind: 'closest', text: `Closest to the edge · Sam ${sam.distanceMm} mm` },
      { kind: 'furthest', text: `Furthest from the edge · Lee ${lee.distanceMm} mm` },
      { kind: 'fell', text: 'Over the edge · 2 players' },
      { kind: 'missing', text: 'No stop · Cy' },
    ])
    expect(s).toMatchObject({ closest: 1, furthest: 3 })
    expect([...s.fell]).toEqual([4, 5])
  })

  it('says when everybody fell, naming the smallest overshoot', () => {
    const r = round([row('Sam', desk.edgeMs + 20, 1), row('Lee', desk.edgeMs + 500, 2)])
    const sam = r.rows[0]?.entry as StopView
    expect(summaryOf(r, 'No stop').lines).toEqual([
      { kind: 'fell', text: 'Everybody fell off.' },
      { kind: 'closest', text: `Smallest overshoot · Sam ${sam.distanceMm} mm` },
    ])
    const tie = round([row('Sam', desk.edgeMs + 20, 1), row('Lee', desk.edgeMs + 20, 1), row('Bo', desk.edgeMs + 500, 3)])
    expect(summaryOf(tie, 'No stop').lines[1]).toEqual({ kind: 'closest', text: 'Joint smallest overshoot · 2 players' })
  })

  it('uses the existing words for ties, one stop, no points and no stops', () => {
    expect(summaryOf(round([row('A', 3000, 1), row('B', 3000, 1)]), 'No stop').lines).toEqual([{ kind: 'closest', text: 'All stops tied' }])
    const a = round([row('A', 3000, 1), row('B', 3000, 1), row('C', 2000, 3)])
    expect(summaryOf(a, 'No stop').lines[0]).toEqual({ kind: 'closest', text: 'Joint closest · 2 players' })
    expect(summaryOf(round([row('A', 3000, 1)]), 'No stop').lines[0]?.text).toMatch(/^Only stop · A \d+ mm$/)
    expect(summaryOf(round([row('A', 3000, 1), row('B', 2000, 2)], false), 'No stop').lines).toEqual([
      { kind: 'plain', text: '2 entries · no points' },
      { kind: 'plain', text: 'The round needs 1.' },
    ])
    expect(summaryOf(round([row('A', null, null)]), 'No stop').lines).toEqual([{ kind: 'plain', text: 'No stops this round' }])
  })

  it('says only what each beat shows, and raises the Judge only with a verdict that has a fall', () => {
    const r = round([row('Sam', desk.edgeMs - 30, 1), row('Lee', desk.edgeMs + 90, 2), row('Kim', 900, 3)])
    const t = timelineOf(r, desk)
    expect(saidAt(r, t, momentAt(t, desk, 100, false))).toBe('3 chalks at the start.')
    expect(saidAt(r, t, momentAt(t, desk, ROLL_AT + 200, false))).toBe('the chalks are rolling.')
    expect(saidAt(r, t, momentAt(t, desk, t.rollEnd + 10, false))).toBe('every chalk has come to rest.')
    expect(saidAt(r, t, momentAt(t, desk, t.batches[0]?.at as number, false))).toBe('the stops of Kim.')
    expect(saidAt(r, t, momentAt(t, desk, t.finalAt, false))).toBe('the final comparison, Sam and Lee.')
    expect(judgeRaises(r, t, t.verdictAt - 1)).toBe(false)
    expect(judgeRaises(r, t, t.verdictAt)).toBe(true)
    expect(judgeRaises(round([row('A', 900, 1), row('B', 2000, 2)]), t, t.verdictAt)).toBe(false)
  })

  it('groups equal stops, gives lanes by name alone, and has lines that hint at nothing', () => {
    const r = round([row('Zed', 3000, 1), row('Amy', 3000, 1), row('Max', 900, 3)])
    expect(stopGroups(r.rows).map((g) => g.names)).toEqual([['Max'], ['Zed', 'Amy']])
    expect([...lanesOf(r.rows)]).toEqual([
      ['Amy', 0],
      ['Max', 1],
      ['Zed', 2],
    ])
    for (const l of LINES) if (l) expect(l).not.toMatch(/\d|win|lose|fell|over/i)
    expect(LINES).toContain(lineFor(1))
  })
})

describe('the polished reveal', () => {
  /** Eight players at eight distinct places: three batches, the longest shape. */
  const eight = (d: Desk) =>
    round(
      Array.from({ length: 8 }, (_, i) => ({
        label: `P${i}`,
        entry: { elapsedMs: 900 + i * 300, ...stopAt(d, 900 + i * 300) },
        place: 8 - i,
        points: '1',
      })),
    )

  it('replays the roll at one and a half times real speed, for every desk the same', () => {
    expect(SPEED).toBe(1.5)
    const t = timelineOf(eight(desk), desk)
    expect(t.rollEnd).toBe(ROLL_AT + rollShownMs(desk.edgeMs))
    expect(rollShownMs(desk.edgeMs)).toBe(Math.ceil((desk.edgeMs + DROP_MS) / 1.5))
  })

  it('takes at most eight seconds with eight players, from the release to the settled verdict, on any desk', () => {
    let slowest = 0
    let quickest = Number.POSITIVE_INFINITY
    for (let s = 1; s <= 3000; s++) {
      const d = generateDesk(s)
      const t = timelineOf(eight(d), d)
      expect(t.settledAt).toBe(longestReveal(d.edgeMs, 8))
      slowest = Math.max(slowest, t.settledAt)
      quickest = Math.min(quickest, t.settledAt)
    }
    expect(slowest).toBeLessThanOrEqual(8000)
    // Even the slowest roll the generator allows.
    expect(longestReveal(LIMITS.maxRollMs, 8)).toBeLessThanOrEqual(8000)
    expect(quickest).toBeGreaterThan(4500)
  })

  it('brings the close-up in after the roll, and makes room for the table from the verdict on', () => {
    const t = timelineOf(eight(desk), desk)
    expect(momentAt(t, desk, t.rollEnd - 1, false).closeUp).toBe(0)
    expect(momentAt(t, desk, t.rollEnd + 1000, false).closeUp).toBe(1)
    expect(momentAt(t, desk, t.verdictAt - 1, false).room).toBe(0)
    const mid = momentAt(t, desk, t.verdictAt + TRANSITION_MS / 2, false).room
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
    expect(momentAt(t, desk, t.verdictAt + TRANSITION_MS, false).room).toBe(1)
    expect(t.settledAt).toBeGreaterThanOrEqual(t.verdictAt + TRANSITION_MS)
  })

  it('with reduced motion, shows the close-up and the room for the table as still steps at the same beats', () => {
    const t = timelineOf(eight(desk), desk)
    for (const age of [t.rollEnd - 1, t.rollEnd, t.verdictAt - 1, t.verdictAt, t.verdictAt + 100])
      expect([age, momentAt(t, desk, age, true).closeUp, momentAt(t, desk, age, true).room]).toEqual([
        age,
        age >= t.rollEnd ? 1 : 0,
        age >= t.verdictAt ? 1 : 0,
      ])
  })
})

describe('the words of a fall', () => {
  it('names one player over the edge, counts more, and keeps the words for everybody', () => {
    const one = round([row('Sam', desk.edgeMs - 30, 1), row('Lee', 900, 2), row('Kim', desk.edgeMs + 60, 3)])
    expect(summaryOf(one, 'No stop').lines).toContainEqual({ kind: 'fell', text: 'Over the edge · Kim' })
    const three = round([row('Sam', desk.edgeMs - 30, 1), row('A', desk.edgeMs + 60, 2), row('B', desk.edgeMs + 90, 3), row('C', desk.edgeMs + 400, 4)])
    expect(summaryOf(three, 'No stop').lines).toContainEqual({ kind: 'fell', text: 'Over the edge · 3 players' })
    const all = round([row('Sam', desk.edgeMs + 20, 1), row('Lee', desk.edgeMs + 500, 2)])
    const sam = all.rows[0]?.entry as StopView
    expect(summaryOf(all, 'No stop').lines).toEqual([
      { kind: 'fell', text: 'Everybody fell off.' },
      { kind: 'closest', text: `Smallest overshoot · Sam ${sam.distanceMm} mm` },
    ])
  })

  it('lets the Presenter say the regulation line only when everybody fell, on some desks by seed', () => {
    let said = 0
    for (let s = 1; s <= 200; s++) {
      if (lineFor(s, true) === ALL_FELL_LINE) said++
      expect(lineFor(s, false)).not.toBe(ALL_FELL_LINE)
    }
    expect(said).toBeGreaterThan(60)
    expect(said).toBeLessThan(140)
    expect(everyoneFell(round([row('Sam', desk.edgeMs + 20, 1)]).rows)).toBe(true)
    expect(everyoneFell(round([row('Sam', desk.edgeMs + 20, 1), row('Lee', 900, 2)]).rows)).toBe(false)
    expect(everyoneFell(round([row('Sam', null, null)]).rows)).toBe(false)
  })
})

describe('the edge close-up', () => {
  const at = (mm: number): number => {
    // A press that stops the chalk mm short of the edge, or as near as a whole millisecond allows.
    let t = 0
    while (stopAt(desk, t + 1).distanceMm >= mm && !stopAt(desk, t + 1).fell) t++
    return t
  }

  it('tells apart two survivors within 3 mm of each other', () => {
    const a = stopAt(desk, at(12))
    let tb = at(12)
    while (stopAt(desk, tb).distanceMm === a.distanceMm) tb--
    const b = stopAt(desk, tb)
    expect(b.distanceMm - a.distanceMm).toBeLessThanOrEqual(3)
    const c = closeUpOf(round([row('Sam', at(12), 1), row('Lee', tb, 2), row('Kim', 900, 3)]).rows)
    expect(c.kind).toBe('near')
    expect(c.rangeMm).toBe(20)
    expect(c.marks.map((m) => m.distanceMm)).toEqual([a.distanceMm, b.distanceMm])
    expect(c.marks.every((m) => m.count === 1)).toBe(true)
  })

  it('shows equal positions as one mark with a count, and leaves out a missing entry', () => {
    const t = at(30)
    const c = closeUpOf(round([row('Sam', t, 1), row('Lee', t, 1), row('Kim', null, null), row('Bo', 900, 4)]).rows)
    expect(c.marks).toHaveLength(1)
    expect(c.marks[0]).toMatchObject({ count: 2, names: ['Sam', 'Lee'] })
  })

  it('writes the nearest distance on the ruler when nobody stopped near the edge', () => {
    const c = closeUpOf(round([row('Sam', 700, 1), row('Lee', 500, 2)]).rows)
    expect(c.kind).toBe('far')
    expect(c.marks).toEqual([])
    expect(c.nearestMm).toBe(stopAt(desk, 700).distanceMm)
  })

  it('shows the edge with the smallest overshoot beyond it when everybody fell', () => {
    const c = closeUpOf(round([row('Sam', desk.edgeMs + 20, 1), row('Lee', desk.edgeMs + 500, 2)]).rows)
    expect(c.kind).toBe('fell')
    expect(c.marks).toHaveLength(1)
    expect(c.marks[0]).toMatchObject({ fell: true, names: ['Sam'] })
    expect(c.beyondMm).toBeGreaterThanOrEqual(c.marks[0]?.distanceMm as number)
  })

  it('shows only the stops on the desk when some fell and some did not, and nothing without a stop', () => {
    const c = closeUpOf(round([row('Sam', at(8), 1), row('Kim', desk.edgeMs + 60, 2), row('Bo', desk.edgeMs + 90, 3)]).rows)
    expect(c.kind).toBe('near')
    expect(c.marks.every((m) => !m.fell)).toBe(true)
    expect(closeUpOf(round([row('Sam', null, null)]).rows).kind).toBe('none')
    // Nobody fell: the same close-up rules.
    expect(closeUpOf(round([row('Sam', at(40), 1), row('Lee', at(90), 2)]).rows)).toMatchObject({ kind: 'near', rangeMm: 200 })
  })
})
