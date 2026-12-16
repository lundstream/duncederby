/** The one Party formatter: splits that sum to 100, never claim an exact half, and never contradict the rank. */
import { describe, expect, it } from 'vitest'
import { generateCake, splitAt } from './cake.ts'
import { closerBeforeRounding, digitsFor, offBy, partyEntryText, partySplit, referenceLine, splitLine } from './party-split.ts'

const cut = (left: number, right: number, position = 40) => ({ position, left, right })
/** The two printed numbers as whole steps of the last decimal. */
const printed = (text: string): number[] => [...text.matchAll(/(\d+)\.(\d+)%/g)].map((m) => Number(`${m[1]}${m[2]}`))

describe('the Party split', () => {
  it('has one decimal by default and one total: the two sides always sum to 100', () => {
    expect(partySplit(cut(2480, 2520), 1)).toEqual({ text: '49.6% / 50.4%', note: null })
    expect(partySplit(cut(2520, 2480), 1).text).toBe('50.4% / 49.6%')
    for (const seed of [1, 7, 2846959161]) {
      const cake = generateCake(seed)
      for (let p = 0; p <= cake.width; p++)
        for (const digits of [1, 2, 3]) {
          const [l, r] = printed(partySplit(splitAt(cake, p), digits).text) as [number, number]
          expect(l + r).toBe(100 * 10 ** digits)
        }
    }
  })

  it('mirrors: the same two areas the other way round print the same two numbers the other way round', () => {
    for (let left = 1; left < 999; left += 7) {
      const a = printed(partySplit(cut(left, 999 - left), 1).text)
      expect(printed(partySplit(cut(999 - left, left), 1).text)).toEqual([...a].reverse())
    }
  })

  it('says "Perfect split" for equal areas only, and "Nearly even" for an unequal one that still prints as even', () => {
    expect(partySplit(cut(2500, 2500), 1)).toEqual({ text: '50.0% / 50.0%', note: 'Perfect split' })
    // One pixel of half a million: three decimals still say 50.000.
    const nearly = cut(249_999, 250_001)
    expect(digitsFor([nearly])).toBe(3)
    expect(splitLine(nearly, [nearly], 3)).toBe('50.000% / 50.000% · Nearly even')
    expect(splitLine(cut(2500, 2500), [cut(2500, 2500)], 1)).toBe('50.0% / 50.0% · Perfect split')
  })

  it('never lets an unequal cut print as an exact half while more decimals can tell', () => {
    const c = cut(2499, 2501)
    expect(partySplit(c, 1).text).toBe('50.0% / 50.0%')
    expect(digitsFor([c])).toBe(2)
    expect(partyEntryText(c, [c])).toBe('49.98% / 50.02%')
  })

  it('adds decimals when two deviations of different rank would print the same, mirrored cuts too', () => {
    // 49.62% left against 50.42% left: both are 0.4 from half at one decimal.
    const a = cut(4962, 5038)
    const b = cut(5042, 4958)
    expect(offBy(a)).toBeLessThan(offBy(b))
    expect(digitsFor([a, b])).toBe(2)
    expect(partyEntryText(a, [a, b])).toBe('49.62% / 50.38%')
    expect(partyEntryText(b, [a, b])).toBe('50.42% / 49.58%')
    // Equal deviations are a tie, however they are mirrored: nothing to tell apart.
    expect(digitsFor([cut(4962, 5038), cut(5038, 4962)])).toBe(1)
    // A cut that nobody could confuse with another one keeps one decimal.
    const c = cut(3120, 6880)
    expect(partyEntryText(c, [a, b, c])).toBe('31.2% / 68.8%')
  })

  it('says "Closer before rounding" only for a cut that beat one it looks equal to', () => {
    const a = cut(499_000, 501_000)
    const b = cut(501_002, 498_998)
    expect(digitsFor([a, b])).toBe(3)
    expect(closerBeforeRounding(a, [a, b], 3)).toBe(true)
    expect(closerBeforeRounding(b, [a, b], 3)).toBe(false)
    expect(partyEntryText(a, [a, b])).toBe('49.900% / 50.100% · Closer before rounding')
    expect(partyEntryText(b, [a, b])).toBe('50.100% / 49.900%')
    expect(closerBeforeRounding(a, [a], 3)).toBe(false)
  })

  it('calls the reference "Best cut", and "Perfect split" only when the two areas are equal', () => {
    expect(referenceLine(cut(2458, 2542), 1)).toBe('Best cut 49.2% / 50.8%')
    expect(referenceLine(cut(2500, 2500), 1)).toBe('Perfect split 50.0% / 50.0%')
    expect(referenceLine(cut(249_999, 250_001), 3)).toBe('Best cut 50.000% / 50.000% · Nearly even')
  })

  it('never shows a missing entry as a cut', () => {
    expect(partyEntryText(null, [cut(1, 2), null])).toBe('Missed')
  })

  it('agrees with the rank on real cakes: of two cuts the better one never prints further from half', () => {
    for (const seed of [3, 11, 2830181542]) {
      const cake = generateCake(seed)
      const cuts = Array.from({ length: cake.width + 1 }, (_, p) => splitAt(cake, p))
      for (let i = 0; i < cuts.length; i += 5)
        for (const other of cuts) {
          const mine = cuts[i] as { left: number; right: number }
          const pair = [mine, other]
          const digits = digitsFor(pair)
          const off = (c: { left: number; right: number }): number => {
            const [l, r] = printed(partySplit(c, digits).text) as [number, number]
            return Math.abs(l - r)
          }
          if (Math.sign(off(mine) - off(other)) !== Math.sign(offBy(mine) - offBy(other))) expect({ mine, other, digits }).toBeNull()
        }
    }
  })
})
