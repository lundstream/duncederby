/**
 * The painted reveal of Hold My Chalk from released data: its beats in the studio's shared rhythm, where
 * every chalk is at any moment, reduced motion at the same beats, a late page past every beat, the round in
 * words with the brief's headlines, and lanes that say nothing about the result.
 */
import { describe, expect, it } from 'vitest'
import { SETTLED_MS } from '../../client/src/studio/look.ts'
import { BOOKS_MS, DROP_MS, PAUSE_MS, ROLL_AT } from './beats.ts'
import { type Desk, generateDesk, LIMITS, plainDesk, stopAt } from './desk.ts'
import { chalkAt, judgeRaises, lanesOf, LINES, lineFor, momentAt, saidAt, stopGroups, summaryOf, timelineOf } from './reveal.ts'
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
    expect(t.rollEnd).toBe(ROLL_AT + desk.edgeMs + DROP_MS)
    expect(t.batches[0]?.at).toBe(t.rollEnd + PAUSE_MS)
    expect(t.batches.map((b) => b.places)).toEqual([[4], [3]])
    expect(t.finalists).toEqual([1, 2])
    expect(momentAt(t, desk, 0, false)).toMatchObject({ books: 0, rolled: 0, verdict: false, suspense: false })
    expect(momentAt(t, desk, BOOKS_MS, false).books).toBe(1)
    expect(momentAt(t, desk, ROLL_AT + 1000, false).rolled).toBe(1000)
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
