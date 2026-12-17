/** The press on the phone: what the screen says at each moment, and that a press never shows where the chalk stopped. */
import { describe, expect, it } from 'vitest'
import { chalkOnView, RESUME_AFTER_MS, rollOffset } from './input.ts'
import { DESK_AREA, inside, PAD_STOP, PHONE_H, STOP } from './layout.ts'
import { inputScreen, padScreen } from './phone-view.ts'
import { deskLayout } from './scene.ts'
import { generateDesk, positionAt } from './desk.ts'
import { partyStopLine } from './words.ts'

describe('the phone while the chalk rolls', () => {
  it('offers Stop and the rolling chalk until the press, then neither', () => {
    const rolling = inputScreen({ lock: 'none', cue: true }, 'Round 1 of 3')
    expect(rolling).toMatchObject({ stop: true, chalk: true, cue: true, headline: ['Stop it!'] })
    expect(rolling.lines[0]).toBe('Round 1 of 3')
    for (const lock of ['sending', 'locked', 'failed'] as const) expect(inputScreen({ lock }, '')).toMatchObject({ stop: false, chalk: false })
    expect(inputScreen({ lock: 'none', timeUp: true }, '')).toMatchObject({ stop: false, chalk: false, headline: ['Time is up'] })
  })

  it('says "Stopped." and, where a TV shows the reveal, "Look at the TV."', () => {
    expect(inputScreen({ lock: 'locked', tv: true }, '')).toMatchObject({ headline: ['Stopped.'], lines: ['Look at the TV.'] })
    expect(inputScreen({ lock: 'locked', tv: false }, '').lines).toEqual(['Wait for the reveal.'])
    expect(inputScreen({ lock: 'locked', untimed: true }, '').lines).toEqual(['Your stop is in.'])
    expect(padScreen({ lock: 'locked', timeUp: false })).toMatchObject({ headline: 'Stopped.', stop: false })
  })

  it('never words the screen with an en dash', () => {
    for (const s of [inputScreen({ lock: 'none' }, 'Round 1'), inputScreen({ lock: 'locked', tv: true }, ''), inputScreen({ lock: 'failed' }, '')])
      for (const t of [...s.headline, ...s.lines]) expect(t).not.toContain(String.fromCharCode(0x2013))
  })

  it('has a Stop control filling the lower part of the phone, out of the desk picture', () => {
    expect(STOP.h).toBeGreaterThanOrEqual(100)
    expect(STOP.w).toBeGreaterThanOrEqual(160)
    expect(STOP.y + STOP.h).toBeLessThanOrEqual(PHONE_H)
    expect(STOP.y).toBeGreaterThan(DESK_AREA.y + DESK_AREA.h)
    expect(inside(STOP, STOP.x + 1, STOP.y + 1)).toBe(true)
    expect(inside(STOP, STOP.x + 1, DESK_AREA.y)).toBe(false)
    expect(PAD_STOP.h).toBeGreaterThanOrEqual(70)
  })

  it('hides the chalk once it reaches the books, and never draws it past them', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const d = generateDesk(seed)
      const l = deskLayout(DESK_AREA)
      expect(chalkOnView(l, d, 0)).toBe(true)
      // Half of it still shows beside the books as it goes in; one chalk's width further it is gone.
      const mmPerPx = d.lengthMm / (l.edge - l.left)
      expect(chalkOnView(l, d, d.booksMm + Math.ceil((l.r + 2) * mmPerPx))).toBe(false)
      expect(chalkOnView(l, d, d.lengthMm)).toBe(false)
      expect(chalkOnView(l, d, positionAt(d, d.edgeMs + 500))).toBe(false)
    }
  })

  it('keeps the figure with its unit on a narrow phone', () => {
    const on = partyStopLine({ elapsedMs: 1, positionMm: 1, fell: false, distanceMm: 203 })
    expect(`You: ${on}`.split(' ')).toEqual(['You:', '203 mm', 'from the edge'])
    const off = partyStopLine({ elapsedMs: 1, positionMm: 1, fell: true, distanceMm: 46 })
    expect(off.split(' ').at(-1)).toBe('by 46 mm')
  })
})

describe('a reload in the middle of the round', () => {
  const d = generateDesk(3)

  it('starts a fresh roll at the start cue, and goes on from the countdown after a reload', () => {
    // The first moment of a round on a phone: its own cue, whatever the network took.
    expect(rollOffset(10_000, 9_950)).toBe(0)
    expect(rollOffset(10_000, 10_000 - (RESUME_AFTER_MS - 1))).toBe(0)
    // Reloaded during the roll, before the edge: the chalk goes on from where the round's clock says it is.
    expect(rollOffset(10_000, 7_000)).toBe(3_000)
    // Solo has no clock: always a fresh roll.
    expect(rollOffset(0, null)).toBe(0)
  })

  it('shows a chalk past the edge as gone over, after a reload late in the round', () => {
    const offset = rollOffset(10_000, 10_000 - (d.edgeMs + 200))
    expect(offset).toBe(d.edgeMs + 200)
    expect(positionAt(d, offset)).toBeGreaterThan(d.lengthMm)
    const s = inputScreen({ lock: 'none', pastEdge: true, tv: true }, 'Round 2 of 3')
    expect(s).toMatchObject({ headline: ['Gone over'], stop: true, chalk: false })
    expect(s.lines).toEqual(['Round 2 of 3', 'It went over the edge', 'while the page reloaded.'])
    // Before the edge after a reload: the ordinary screen.
    expect(inputScreen({ lock: 'none', pastEdge: false }, '')).toMatchObject({ headline: ['Stop it!'], stop: true, chalk: true })
  })

  it('never shows a clock', () => {
    for (const s of [inputScreen({ lock: 'none' }, ''), inputScreen({ lock: 'locked', tv: true }, ''), inputScreen({ lock: 'none', pastEdge: true }, '')])
      expect(s.clock).toBe(false)
  })
})
