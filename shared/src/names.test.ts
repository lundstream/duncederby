import { describe, expect, it } from 'vitest'
import { cleanName, generatedLabel, labelFor, labelKey, NAME_MAX } from './names.ts'

describe('names', () => {
  it('keep at most 12 characters, collapse spaces and drop control characters', () => {
    expect(NAME_MAX).toBe(12)
    expect(cleanName('  Anna   Lee  ')).toBe('Anna Lee')
    expect(cleanName('Abcdefghijklmnop')).toBe('Abcdefghijkl')
    const hidden = (cp: number): string => String.fromCodePoint(cp)
    expect(cleanName(`A${hidden(0)}n${hidden(0x200b)}n${hidden(0x202e)}a`)).toBe('Anna')
    expect(cleanName('Åsa 🙂🙂🙂')).toBe('Åsa 🙂🙂🙂')
    expect(cleanName('   ')).toBeNull()
    expect(cleanName(42)).toBeNull()
  })

  it('allow duplicates, shown with a visible number', () => {
    expect(labelFor('Anna', [])).toBe('Anna')
    expect(labelFor('Anna', ['Bo', 'Anna'])).toBe('Anna (2)')
    expect(labelFor('anna', ['Anna', 'ANNA (2)'])).toBe('anna (3)')
  })

  it('keep numbering until the label is unique, also when a number was typed', () => {
    const room = (names: string[]): string[] => {
      const labels: string[] = []
      for (const n of names) labels.push(labelFor(n, labels))
      return labels
    }
    expect(room(['Anna', 'Anna', 'Anna (2)'])).toEqual(['Anna', 'Anna (2)', 'Anna (3)'])
    expect(room(['Anna', 'Anna', 'Anna (2)', 'Anna (3)'])).toEqual(['Anna', 'Anna (2)', 'Anna (3)', 'Anna (4)'])
    // A typed number that is free stays as typed; only a name that is taken moves on to the next free number.
    expect(room(['Anna', 'Anna (3)', 'Anna', 'Anna'])).toEqual(['Anna', 'Anna (3)', 'Anna (2)', 'Anna (4)'])
    expect(room(['Anna (2) (2)', 'Anna (2) (2)'])).toEqual(['Anna (2) (2)', 'Anna (2)'])
    expect(room(['(2)', '(2)'])).toEqual(['(2)', '(2) (2)'])
    expect(room(['Anna (2)', 'Anna', 'Anna'])).toEqual(['Anna (2)', 'Anna', 'Anna (3)'])
    const many = room(['Anna', 'anna', 'Anna (2)', 'ANNA (3)', 'Anna', 'Anna (2) (2)', 'Anna (2)'])
    expect(new Set(many.map(labelKey)).size).toBe(many.length)
  })

  it('are compared the way they look: case, spaces, composed letters and invisible signs make no difference', () => {
    const of = (...cps: number[]): string => String.fromCodePoint(...cps)
    expect(labelKey(`Zoe${of(0x308)}`)).toBe(labelKey(`Zo${of(0xeb)}`))
    expect(labelKey(`An${of(0xad)}na`)).toBe(labelKey('anna'))
    expect(labelKey(`Anna${of(0xa0)}(2)`)).toBe(labelKey('Anna (2)'))
    expect(labelKey('Anna')).not.toBe(labelKey('Anne'))
  })

  it('are generated as "Lurker #N" where names are off', () => {
    expect(generatedLabel(4)).toBe('Lurker #4')
  })
})
