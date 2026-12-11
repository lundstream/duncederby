/**
 * Half Baked's input screens (moved from the phone's and the control page's view tests when the
 * game moved into its own folder; the assertions are the same).
 */
import { describe, expect, it } from 'vitest'
import { type InputLocal, inputScreen, padScreen } from './phone-view.ts'

const local = (o: Partial<InputLocal> = {}): InputLocal => ({ lock: 'none', aimed: false, ...o })
const intro = 'Round 1: 4 advance'
const head = (s: { headline: string[] }): string => s.headline.join(' ')

describe('Half Baked on the phone: the largest text says what to do', () => {
  it('asks to drag, then to confirm, and offers Confirm only after aiming', () => {
    expect(head(inputScreen(local(), intro))).toBe('Drag to aim')
    expect(inputScreen(local(), intro).confirm).toBeFalsy()
    const aimed = inputScreen(local({ aimed: true }), intro)
    expect(head(aimed)).toBe('Tap Confirm')
    expect(aimed.confirm).toBe(true)
  })

  it('shows the locked state only after the server acknowledged the cut', () => {
    const sending = inputScreen(local({ lock: 'sending', aimed: true }), intro)
    expect(head(sending)).toBe('Sending your cut')
    expect(sending.confirm).toBeFalsy()
    expect(head(inputScreen(local({ lock: 'locked' }), intro))).toBe('Cut locked')
    // A dropped connection while sending says so, and keeps saying "Sending".
    const offline = inputScreen(local({ lock: 'sending', notes: ['Connection lost. Reconnecting.'] }), intro)
    expect(head(offline)).toBe('Sending your cut')
    expect(offline.lines.join(' ')).toContain('Reconnecting')
  })

  it('never uses an en dash', () => {
    for (const l of [
      local(),
      local({ aimed: true }),
      local({ lock: 'sending' }),
      local({ lock: 'locked' }),
      local({ lock: 'failed' }),
      local({ timeUp: true }),
    ]) {
      const s = inputScreen(l, intro)
      for (const t of [...s.headline, ...s.lines]) expect(t).not.toContain('–')
    }
  })
})

describe('the phone is the player clock', () => {
  it('gives its own start cue on a bright band, then asks to drag', () => {
    const cue = inputScreen(local({ cue: true }), intro)
    expect(head(cue)).toBe('Cut now')
    expect(cue.cue).toBe(true)
    expect(cue.interactive).toBe(true)
    expect(cue.clock).toBe(true)
    // Once the player has aimed, the cue gives way to the confirm step.
    expect(head(inputScreen(local({ cue: true, aimed: true }), intro))).toBe('Tap Confirm')
  })

  it('stops taking a confirmation at its own visible zero', () => {
    const s = inputScreen(local({ aimed: true, timeUp: true }), intro)
    expect(head(s)).toBe('Time is up')
    expect(s.confirm).toBeFalsy()
    expect(s.interactive).toBe(false)
    // A cut already on its way is still being sent; one already acknowledged stays locked.
    expect(head(inputScreen(local({ lock: 'sending', timeUp: true }), intro))).toBe('Sending your cut')
    expect(head(inputScreen(local({ lock: 'locked', timeUp: true }), intro))).toBe('Cut locked')
  })

  it('has no clock in solo play', () => {
    expect(inputScreen(local({ untimed: true }), intro).clock).toBe(false)
    expect(inputScreen(local({ untimed: true, lock: 'locked' }), intro).lines[0]).toBe('Your cut is in.')
  })
})

describe("the Host's cut pad on the control page", () => {
  it("gives the Host's cut a confirm step and stops at the visible zero", () => {
    expect(padScreen({ lock: 'none', aimed: false, timeUp: false })).toEqual({ headline: 'Drag to aim', interactive: true, confirm: false })
    expect(padScreen({ lock: 'none', aimed: true, timeUp: false })).toEqual({ headline: 'Tap Confirm', interactive: true, confirm: true })
    expect(padScreen({ lock: 'sending', aimed: true, timeUp: false }).headline).toBe('Sending your cut')
    expect(padScreen({ lock: 'locked', aimed: false, timeUp: false }).headline).toBe('Cut locked')
    expect(padScreen({ lock: 'none', aimed: true, timeUp: true })).toEqual({ headline: 'Time is up', interactive: false, confirm: false })
  })
})
