/**
 * The stage fixes from the rehearsal through the public address: the lobby's two counts have room,
 * the final's two sides are written in the same form, and two cuts closer than four stage pixels
 * are still told apart.
 */
import { FONTS } from '@duncederby/shared/profile/fonts.ts'
import { describe, expect, it } from 'vitest'
import { CLOSE_PX, closePairs, sideBySide } from '../../../games/half-baked/draw.ts'
import { cutLines } from '../../../games/half-baked/split.ts'
import type { Mark } from '../kit/contract.ts'
import { ascent, lineHeight } from '../profile/stage-ui.ts'
import { FLOOR_Y, LOBBY_ROWS, finalColumns } from './render.ts'

const font = FONTS['jersey-10']

/** Rows a line of text covers on the stage, halo included: [top, bottom). */
function textBox(top: number, scale: number, descender: boolean): [number, number] {
  const baseline = top + ascent(font, scale)
  const capTop = baseline - font.capHeight * scale
  const bottom = descender ? top + lineHeight(font, scale) : baseline
  return [capTop - 1, bottom + 1]
}

describe('the lobby', () => {
  it('leaves a free row between "N joined" and "N test bots", and keeps both above the floor', () => {
    const joined = textBox(LOBBY_ROWS.joined, 2, true) // "joined" has a descender
    const bots = textBox(LOBBY_ROWS.bots, 1, false)
    expect(joined[1]).toBeLessThan(bots[0])
    expect(bots[1]).toBeLessThanOrEqual(FLOOR_Y)
  })
})

describe('the final', () => {
  const hb = { entryLines: cutLines }

  it('shows both sides in the same form: the split, then how far from a perfect cut in pixels', () => {
    // 52/48 against a cut that rounds to 50/50: both are a split and an "Off by" line.
    const cols = finalColumns({ host: { position: 40, left: 2600, right: 2400 }, challenger: { position: 42, left: 2499, right: 2503 } }, hb)
    expect(cols.host).toEqual(['52 / 48', 'Off by 200 px'])
    expect(cols.challenger).toEqual(['50 / 50', 'Off by 4 px', 'Almost 50/50'])
  })

  it('uses "Almost 50/50" only as an addition, never instead of the figures', () => {
    for (const [l, r] of [
      [2499, 2503],
      [4990, 5010],
      [3, 4],
    ] as const) {
      const lines = cutLines({ position: 1, left: l, right: r })
      if (lines.includes('Almost 50/50')) {
        expect(lines[0]).toMatch(/^\d+ \/ \d+$/)
        expect(lines[1]).toMatch(/^Off by \d+ px$/)
      }
    }
    expect(cutLines(null)).toEqual(['Missed'])
    expect(cutLines({ position: 1, left: 50, right: 50 })).toEqual(['50 / 50', 'Perfect cut'])
  })
})

describe('two cut lines close together', () => {
  const mark = (position: number, color: Mark['color'], label: string): Mark => ({ entry: { position, left: 1, right: 1 }, color, label })

  it('pairs two named cuts closer than four stage pixels, and leaves farther ones alone', () => {
    const host = mark(40, 'primary', 'Host')
    expect(closePairs([mark(41, 'secondary', 'Challenger'), host])).toHaveLength(1)
    expect(closePairs([mark(40 + CLOSE_PX - 1, 'secondary', 'Challenger'), host])).toHaveLength(1)
    expect(closePairs([mark(40 + CLOSE_PX, 'secondary', 'Challenger'), host])).toHaveLength(0)
    // The same cut by both: still two lines.
    expect(closePairs([mark(40, 'secondary', 'Challenger'), host])).toHaveLength(1)
  })

  it('draws a pair side by side in their two colors with a one-pixel gap, left to right in cut order', () => {
    const [a, b] = closePairs([mark(41, 'secondary', 'Challenger'), mark(40, 'primary', 'Host')])[0] as [Mark, Mark]
    expect(a.label).toBe('Host')
    expect(b.label).toBe('Challenger')
    const cols = sideBySide(a, b)
    expect(cols.gap - cols.left).toBe(1)
    expect(cols.right - cols.gap).toBe(1)
  })
})
