import { describe, expect, it } from 'vitest'
import type { Entry } from '../game/contract.ts'
import { partyEnd, pointsText, roundPoints, standings } from './points.ts'

const e = (rank: number): Entry => ({ rank, measure: null })
const outcomes = (o: Record<string, number | null>) => new Map(Object.entries(o).map(([k, v]) => [k, v === null ? null : e(v)]))

describe('the Points format: one round', () => {
  it('gives N - 1 down to 0 for a roster of N', () => {
    const r = roundPoints(['a', 'b', 'c', 'd'], outcomes({ a: 5, b: 1, c: 9, d: 3 }), 1)
    expect(r.counted).toBe(true)
    expect(r.doubled).toEqual({ b: 6, d: 4, a: 2, c: 0 })
    expect(r.place).toEqual({ b: 1, d: 2, a: 3, c: 4 })
  })

  it('lets tied places share the average of their points', () => {
    const r = roundPoints(['a', 'b', 'c', 'd'], outcomes({ a: 1, b: 2, c: 2, d: 3 }), 1)
    // b and c share places 2 and 3: (2 + 1) / 2 = 1.5 each.
    expect(r.doubled).toEqual({ a: 6, b: 3, c: 3, d: 0 })
    expect([pointsText(r.doubled.b as number), pointsText(r.doubled.a as number)]).toEqual(['1.5', '3'])
    expect(r.place).toEqual({ a: 1, b: 2, c: 2, d: 4 })
  })

  it('gives "No entry" 0, below every valid entry, even below a valid last place', () => {
    const r = roundPoints(['a', 'b', 'c', 'd'], outcomes({ a: 1, b: null, c: 7, d: null }), 1)
    expect(r.doubled).toEqual({ a: 6, b: 0, c: 4, d: 0 })
    expect(r.place).toEqual({ a: 1, b: null, c: 2, d: null })
    expect(r.entries).toBe(2)
  })

  it('gives nobody points when the round has fewer valid entries than its game needs', () => {
    const r = roundPoints(['a', 'b', 'c', 'd'], outcomes({ a: 1, b: null, c: 2, d: null }), 3)
    expect(r.counted).toBe(false)
    expect(r.entries).toBe(2)
    expect(Object.values(r.doubled)).toEqual([0, 0, 0, 0])
  })
})

describe('the Points format: the end', () => {
  const roster = ['a', 'b', 'c', 'd']

  it('announces one winner and puts the cap on a clear last place', () => {
    expect(partyEnd(roster, { a: 10, b: 6, c: 4, d: 2 })).toEqual({ winners: ['a'], capOn: 'd', sharedLast: false, allEqual: false })
  })

  it('makes a shared first place joint winners', () => {
    expect(partyEnd(roster, { a: 10, b: 10, c: 4, d: 2 }).winners).toEqual(['a', 'b'])
  })

  it('draws nobody for a shared last place', () => {
    expect(partyEnd(roster, { a: 10, b: 6, c: 2, d: 2 })).toEqual({ winners: ['a'], capOn: null, sharedLast: true, allEqual: false })
  })

  it('puts the cap on nobody when every player has the same total', () => {
    expect(partyEnd(roster, { a: 3, b: 3, c: 3, d: 3 })).toEqual({ winners: ['a', 'b', 'c', 'd'], capOn: null, sharedLast: false, allEqual: true })
  })

  it('orders the standings by total, ties sharing a place', () => {
    expect(standings(roster, { a: 3, b: 7, c: 3, d: 1 })).toEqual([
      { id: 'b', doubled: 7, place: 1 },
      { id: 'a', doubled: 3, place: 2 },
      { id: 'c', doubled: 3, place: 2 },
      { id: 'd', doubled: 1, place: 4 },
    ])
  })
})
