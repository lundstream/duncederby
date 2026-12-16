import { describe, expect, it } from 'vitest'
import { tableOf } from './painted-reveal.ts'

const rows = ['P (2)', 'Q', 'P'].map((label, i) => ({ label, entry: {}, place: i === 2 ? 3 : 1, points: i === 2 ? '0' : '1.5' }))
const standings = ['P', 'Q', 'P (2)'].map((label, i) => ({ label, place: i === 0 ? 1 : 2, total: i === 0 ? '4' : '3.5' }))

describe('released Party comparison', () => {
  it('preserves official order, ties and formatted scores when round and overall leaders differ', () => {
    const table = tableOf({ rows, standings, counted: true })
    expect(table.rows.map(({ label, total, place }) => ({ label, total, place }))).toEqual(standings)
    expect(table.rows.map((s) => [s.leader, s.round?.points, s.round?.winner])).toEqual([
      [true, '+0', false],
      [false, '+1.5', true],
      [false, '+1.5', true],
    ])
  })

  it('withholds every award for duplicate, missing, extra or inexact labels', () => {
    const duplicate = <T extends { label: string }>(list: T[]) => list.map((r, i) => (i === 1 ? { ...r, label: 'P' } : r))
    for (const input of [
      { rows: duplicate(rows), standings },
      { rows, standings: duplicate(standings) },
      { rows: duplicate(rows), standings: duplicate(standings) },
      { rows: rows.slice(1), standings },
      { rows, standings: standings.slice(1) },
      { rows: rows.map((r) => ({ ...r, label: r.label.toLowerCase() })), standings },
    ]) {
      const table = tableOf({ ...input, counted: true })
      expect(table.joined).toBe(false)
      expect(table.rows).toEqual(input.standings.map((s) => ({ ...s, leader: s.place === 1, round: null })))
    }
  })
})
