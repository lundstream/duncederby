/** The shared rhythm of a painted reveal: batches from the worst place up, the two best together, the verdict, the gavel. */
import { describe, expect, it } from 'vitest'
import { beatAt, MAX_BATCHES, placesOf, placesWithBeat, RHYTHM, rhythmOf } from './painted-rhythm.ts'

const rows = (places: Array<number | null>) => places.map((place, i) => ({ label: `P${i + 1}`, entry: place === null ? null : { any: i }, place, points: '1' }))

describe('the shared rhythm', () => {
  it('lists the places with a valid entry, best first, and gives a beat to the first eight lines only', () => {
    expect(placesOf(rows([3, 1, null, 2, 1]))).toEqual([1, 2, 3])
    expect([...placesWithBeat(rows([1, 2, 3]))]).toEqual([1, 2, 3])
    // Ten entries: only the first eight lines get a beat.
    expect(placesWithBeat(rows([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).size).toBe(8)
  })

  it('names the lower places in at most three batches from the bottom, then the two best, then the verdict', () => {
    const t = rhythmOf({ rows: rows([1, 2, 3, 4, 5, 6, 7, 8]), counted: true }, 2000)
    expect(t.race).toBe(true)
    expect(t.batches.length).toBe(MAX_BATCHES)
    expect(t.batches[0]?.at).toBe(2000)
    // The lowest places first, the larger batches first.
    expect(t.batches.map((b) => b.places)).toEqual([
      [8, 7],
      [6, 5],
      [4, 3],
    ])
    expect(t.finalAt).toBe(2000 + 3 * RHYTHM.batch)
    expect(t.finalists).toEqual([1, 2])
    expect(t.verdictAt).toBe(t.finalAt + RHYTHM.verdict)
    expect(t.settledAt).toBe(t.verdictAt + RHYTHM.gavel)
  })

  it('has no race for one place, all tied or an uncounted round, and settles where the game says', () => {
    for (const r of [
      { rows: rows([1]), counted: true },
      { rows: rows([1, 1, 1]), counted: true },
      { rows: rows([1, 2]), counted: false },
      { rows: rows([null, null]), counted: true },
    ]) {
      expect(rhythmOf(r, 1600)).toMatchObject({ race: false, batches: [], verdictAt: 0, settledAt: 0 })
      expect(rhythmOf(r, 9000, 5000)).toMatchObject({ race: false, verdictAt: 5000, settledAt: 5000 })
    }
  })

  it('calls out one batch at a time, then the finalists, and swings the gavel once at the verdict unless motion is reduced', () => {
    const t = rhythmOf({ rows: rows([1, 2, 3, 4]), counted: true }, 1000)
    expect([...beatAt(t, 999, false).calling]).toEqual([])
    expect([...beatAt(t, 1000, false).calling]).toEqual([4])
    expect([...beatAt(t, 1000 + RHYTHM.batch, false).calling]).toEqual([3])
    expect([...beatAt(t, t.finalAt, false).calling]).toEqual([1, 2])
    expect(beatAt(t, t.verdictAt - 1, false).verdict).toBe(false)
    const at = beatAt(t, t.verdictAt, false)
    expect(at.verdict).toBe(true)
    expect([...at.calling]).toEqual([])
    expect(beatAt(t, t.verdictAt + RHYTHM.gavel / 2, false).gavel).toBeLessThan(0)
    expect(beatAt(t, t.verdictAt + RHYTHM.gavel / 2, true).gavel).toBe(0)
    expect(beatAt(t, t.settledAt, false).gavel).toBe(0)
  })
})
