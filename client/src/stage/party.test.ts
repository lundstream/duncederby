/** The Party stage's labels: shortened to fit, a label's number always stays visible. */
import { describe, expect, it } from 'vitest'
import { shorten } from './party.ts'

// Five pixels a character: the rule, not the font, is what is tested here.
const width = (s: string): number => s.length * 5

describe('Party labels on the stage', () => {
  it('keep their number when they are shortened, so duplicates stay apart', () => {
    expect(shorten(width, 'Bo', 50)).toBe('Bo')
    const lurker = shorten(width, '1. Lurker #14', 50)
    expect(lurker).toBe('1. Lu. #14')
    const dup = shorten(width, '2. Annabelle Lee (2)', 65)
    expect(shorten(width, '3. Anna Lee (2)', 60)).toBe('3. Anna. (2)')
    expect(dup).toBe('2. Annab. (2)')
    expect(width(dup)).toBeLessThanOrEqual(65)
    expect(shorten(width, 'Think Like Everyone Else', 60)).toBe('Think Like.')
  })
})
