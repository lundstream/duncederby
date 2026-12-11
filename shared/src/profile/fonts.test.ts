import { describe, expect, it } from 'vitest'
import { FONT_IDS, FONTS, TYPE_STEPS, stepSize } from './fonts.ts'

describe.each(FONT_IDS)('type scale for %s', (id) => {
  const font = FONTS[id]

  it.each(TYPE_STEPS)('renders %s at whole multiples of the native size', (step) => {
    for (const wide of [false, true]) {
      const s = stepSize(font, step, wide)
      expect(Number.isInteger(s.multiple)).toBe(true)
      expect(s.multiple).toBeGreaterThanOrEqual(1)
      // One font pixel is `multiple` CSS px, so the line height is a whole number of font pixels.
      expect(s.size / font.nativePx).toBeCloseTo(s.multiple, 9)
      expect(Number.isInteger(s.line / s.multiple)).toBe(true)
      expect(s.line).toBeGreaterThan(s.size * 0.99)
    }
  })

  it('never gets smaller towards the larger steps or on wide screens', () => {
    for (const wide of [false, true]) {
      const sizes = TYPE_STEPS.map((step) => stepSize(font, step, wide).size)
      for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1] as number)
    }
    for (const step of TYPE_STEPS) expect(font.steps[step].wide).toBeGreaterThanOrEqual(font.steps[step].narrow)
  })

  it('keeps body text at a readable size (at least 16 CSS px)', () => {
    expect(stepSize(font, 'body', false).size).toBeGreaterThanOrEqual(16)
    expect(stepSize(font, 'small', false).size).toBeGreaterThanOrEqual(16)
  })

  it('records a verified open license', () => {
    expect(font.license.spdx).toBe('OFL-1.1')
    expect(font.license.copyright).toMatch(/Copyright/)
  })
})
