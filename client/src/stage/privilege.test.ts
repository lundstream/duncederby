import { judgeCut } from '../../../games/half-baked/scoring.ts'
import { compareCuts } from '../../../games/half-baked/split.ts'
import { words } from '../../../games/half-baked/words.ts'
import { describe, expect, it } from 'vitest'
import { FIRST_SAVE_NOTE, STEP_MS, privilegeSequence as sequenceOf, privilegeStep, privilegeWords } from './privilege.ts'

/** The fixture game's comparison and words: Half Baked's. */
const privilegeSequence = (rv: Parameters<typeof sequenceOf>[0]) => sequenceOf(rv, { compare: compareCuts, words })

const cut = (left: number, right: number) => ({ position: 10, left, right })

describe('the privilege reveal', () => {
  it('is only for a save with someone advancing', () => {
    expect(privilegeSequence({ hostSaved: false, host: cut(40, 60), lastAdvancing: cut(48, 52), hostSaves: 0 })).toBeNull()
    expect(privilegeSequence({ hostSaved: true, host: null, lastAdvancing: null, hostSaves: 1 })).toBeNull()
  })

  it("shows the Host's split, then the last advancing viewer's, from the real pixel counts", () => {
    const seq = privilegeSequence({ hostSaved: true, host: cut(3700, 6300), lastAdvancing: cut(4700, 5300), hostSaves: 2 })
    expect(seq).toEqual({
      host: { label: 'Host', value: '37/63', missed: false },
      lastIn: { label: 'Last in', value: '47/53', missed: false },
      exact: false,
      note: null,
    })
  })

  it('shows the exact margins in pixels when the rounded splits look the same', () => {
    // 4980 / 5020 and 4990 / 5010 both round to 50/50 ("Almost 50/50"), and the Host is 20 px further off.
    expect(judgeCut(4980, 5020).headline).toBe(judgeCut(4990, 5010).headline)
    const seq = privilegeSequence({ hostSaved: true, host: cut(4980, 5020), lastAdvancing: cut(4990, 5010), hostSaves: 2 })
    expect(seq?.exact).toBe(true)
    expect(seq?.host.value).toBe('Off by 40 px')
    expect(seq?.lastIn.value).toBe('Off by 20 px')
    // Mirrored splits look the same too: 47/53 against 53/47.
    const mirrored = privilegeSequence({ hostSaved: true, host: cut(5302, 4698), lastAdvancing: cut(4700, 5300), hostSaves: 2 })
    expect(mirrored?.exact).toBe(true)
    expect(mirrored?.host.value).toBe('Off by 604 px')
    expect(mirrored?.lastIn.value).toBe('Off by 600 px')
  })

  it('says the Host missed, with no invented split', () => {
    const seq = privilegeSequence({ hostSaved: true, host: null, lastAdvancing: cut(4700, 5300), hostSaves: 2 })
    expect(seq?.host).toEqual({ label: 'Host', value: 'Missed the cut', missed: true })
    expect(privilegeWords(seq!, 1)).toEqual(['Host missed the cut'])
    expect(JSON.stringify(seq?.host)).not.toMatch(/\d/)
  })

  it('names the last viewer in "Challenger" in the round that decides the Challenger', () => {
    const seq = privilegeSequence({ hostSaved: true, host: null, lastAdvancing: cut(4700, 5300), hostSaves: 2, next: 'final' })
    expect(seq?.lastIn.label).toBe('Challenger')
    expect(privilegeWords(seq!, 3)).toEqual(['Host missed the cut', 'Challenger 47/53', 'Saved by streamer privilege'])
  })

  it('adds what the first save changes, and only on the first save', () => {
    expect(privilegeSequence({ hostSaved: true, host: cut(40, 60), lastAdvancing: cut(48, 52), hostSaves: 1 })?.note).toBe(FIRST_SAVE_NOTE)
    expect(FIRST_SAVE_NOTE).toBe('A tie in the final now goes to the Challenger.')
    expect(privilegeSequence({ hostSaved: true, host: cut(40, 60), lastAdvancing: cut(48, 52), hostSaves: 3 })?.note).toBeNull()
  })

  it('plays in steps: the Host, then the last in, then the stamp, then the note', () => {
    expect(privilegeStep(0)).toBe(1)
    expect(privilegeStep(STEP_MS - 1)).toBe(1)
    expect(privilegeStep(STEP_MS)).toBe(2)
    expect(privilegeStep(2 * STEP_MS)).toBe(3)
    expect(privilegeStep(3 * STEP_MS)).toBe(4)
    const seq = privilegeSequence({ hostSaved: true, host: cut(37, 63), lastAdvancing: cut(47, 53), hostSaves: 1 })!
    expect(privilegeWords(seq, 4)).toEqual(['Host 37/63', 'Last in 47/53', 'Saved by streamer privilege', FIRST_SAVE_NOTE])
    expect(privilegeWords(seq, 2)).toEqual(['Host 37/63', 'Last in 47/53'])
  })
})
