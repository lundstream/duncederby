/** The shared verdict: the table joined only by an exact label, the callouts, label spreading, the words. */
import { describe, expect, it } from 'vitest'
import { calloutNames, listNames, MAX_ROWS, outcomeWords, spreadLabels, tableOf } from './painted-verdict.ts'

const row = (label: string, place: number | null, points: string) => ({ label, entry: place === null ? null : {}, place, points })
const standing = (label: string, place: number, total: string) => ({ label, place, total })

describe('the shared verdict', () => {
  it('joins the round to the standings by exact label only, one to one', () => {
    const t = tableOf({
      rows: [row('Sam', 1, '3'), row('Lee', 2, '1'), row('Kim', null, '0')],
      standings: [standing('Lee', 1, '5'), standing('Sam', 2, '4'), standing('Kim', 3, '0')],
      counted: true,
    })
    expect(t.joined).toBe(true)
    expect(t.rows.map((r) => [r.place, r.label, r.round?.points, r.round?.winner, r.round?.missing, r.leader])).toEqual([
      [1, 'Lee', '+1', false, false, true],
      [2, 'Sam', '+3', true, false, false],
      [3, 'Kim', '+0', false, true, false],
    ])
    // Two players with one label: nobody is given points that may be the other's.
    const twice = tableOf({ rows: [row('Sam', 1, '3'), row('Sam', 2, '1')], standings: [standing('Sam', 1, '3'), standing('Sam', 2, '1')], counted: true })
    expect(twice.joined).toBe(false)
    expect(twice.rows.every((r) => r.round === null)).toBe(true)
  })

  it('lists at most eight players and counts the rest', () => {
    const many = Array.from({ length: 11 }, (_, i) => standing(`P${i}`, i + 1, '0'))
    const t = tableOf({ rows: many.map((s) => row(s.label, s.place, '0')), standings: many, counted: true })
    expect(t.rows).toHaveLength(MAX_ROWS - 1)
    expect(t.more).toBe(11 - (MAX_ROWS - 1))
    expect(calloutNames([{ names: ['A', 'B'] }, { names: ['C'] }])).toEqual({
      names: [
        { line: 0, name: 'A' },
        { line: 0, name: 'B' },
        { line: 1, name: 'C' },
      ],
      more: 0,
    })
    expect(calloutNames([{ names: Array.from({ length: 10 }, (_, i) => `N${i}`) }]).more).toBe(3)
  })

  it('spreads labels apart without moving them out of order or out of the area', () => {
    const at = spreadLabels([100, 101, 102], [40, 40, 40], 8, 0, 400)
    for (let i = 1; i < at.length; i++) expect((at[i] as number) - (at[i - 1] as number)).toBeGreaterThanOrEqual(48 - 1e-9)
    expect(spreadLabels([5], [40], 8, 0, 400)[0]).toBe(20)
    expect(spreadLabels([], [], 8, 0, 400)).toEqual([])
  })

  it('says the outcome in one go, the summary and then the table', () => {
    const t = tableOf({ rows: [row('Sam', 1, '3'), row('Lee', 2, '1')], standings: [standing('Sam', 1, '3'), standing('Lee', 2, '1')], counted: true })
    expect(outcomeWords({ lines: [{ kind: 'closest', text: 'Closest to the edge · Sam 12 mm' }] }, t)).toBe(
      'Closest to the edge · Sam 12 mm. Overall: 1st Sam +3, total 3; 2nd Lee +1, total 1.',
    )
    expect(listNames(['A'])).toBe('A')
    expect(listNames(['A', 'B', 'C'])).toBe('A, B and C')
  })
})
