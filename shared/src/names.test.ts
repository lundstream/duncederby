import { describe, expect, it } from 'vitest'
import { cleanName, generatedLabel, labelFor, NAME_MAX } from './names.ts'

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
    expect(labelFor('anna', ['Anna', 'ANNA'])).toBe('anna (3)')
  })

  it('are generated as "Lurker #N" where names are off', () => {
    expect(generatedLabel(4)).toBe('Lurker #4')
  })
})
