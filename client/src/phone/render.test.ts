import { describe, expect, it } from 'vitest'
import { LINE_MAX_W, wrapLine } from './render.ts'

// Six pixels a character: about Jersey 10 at 1x.
const width = (s: string): number => s.length * 6

describe('phone lines', () => {
  it('keeps a line that fits', () => {
    expect(wrapLine(width, 'Host: 52 / 48')).toEqual(['Host: 52 / 48'])
  })

  it('breaks a line wider than the phone at word boundaries, never losing a word', () => {
    const line = 'Challenger: 52 / 48, off by 208 px'
    const parts = wrapLine(width, line)
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(width(p)).toBeLessThanOrEqual(LINE_MAX_W)
    expect(parts.join(' ')).toBe(line)
    // It breaks after the comma, so the figures stay together.
    expect(parts).toEqual(['Challenger: 52 / 48,', 'off by 208 px'])
  })
})
