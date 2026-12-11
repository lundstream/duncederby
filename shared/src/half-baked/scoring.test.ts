import { describe, expect, it } from 'vitest'
import { LINES, reactionLine } from './lines.ts'
import { MAX_TILT, describeCut, judgeCut, leftPercent, resultSentence, scoringDetail, splitLabel, tiltStep } from './scoring.ts'

describe('judgeCut', () => {
  it('calls exactly equal halves a perfect 50/50 with a level scale', () => {
    const r = judgeCut(2500, 2500)
    expect(r).toMatchObject({ leftPct: 50, rightPct: 50, exact: true, almost: false, heavier: null, tilt: 0, band: 'great', headline: 'Perfect 50/50' })
    expect(describeCut(r)).toBe('You cut a perfect 50/50. Both halves are exactly equal.')
  })

  it('calls 499 against 501 "Almost 50/50", names the heavier side and tips one step towards it', () => {
    const r = judgeCut(499, 501)
    expect(r.leftPct).toBe(50)
    expect(r.rightPct).toBe(50)
    expect(r.exact).toBe(false)
    expect(r.almost).toBe(true)
    expect(r.headline).toBe('Almost 50/50')
    expect(r.heavier).toBe('right')
    expect(r.tilt).toBe(1)
    expect(r.band).toBe('great')
    expect(describeCut(r)).toBe('You cut almost 50/50. The right half is heavier.')
    const mirrored = judgeCut(501, 499)
    expect(mirrored.heavier).toBe('left')
    expect(mirrored.tilt).toBe(-1)
  })

  it('never uses the perfect lines for unequal halves', () => {
    for (const [l, r] of [
      [499, 501],
      [2501, 2499],
      [1, 2],
    ] as const) {
      const res = judgeCut(l, r)
      for (let k = 0; k < 20; k++) expect(LINES.perfect).not.toContain(reactionLine(res, k))
    }
  })

  it('handles a cut at the left edge (nothing on the left)', () => {
    const r = judgeCut(0, 4000)
    expect([r.leftPct, r.rightPct]).toEqual([0, 100])
    expect(r.heavier).toBe('right')
    expect(r.tilt).toBe(MAX_TILT)
    expect(r.band).toBe('terrible')
    expect(r.headline).toBe('0/100')
  })

  it('handles a cut at the right edge (nothing on the right)', () => {
    const r = judgeCut(4000, 0)
    expect([r.leftPct, r.rightPct]).toEqual([100, 0])
    expect(r.heavier).toBe('left')
    expect(r.tilt).toBe(-MAX_TILT)
    expect(r.band).toBe('terrible')
  })

  it('keeps the numbers, the heavier side and the tilt consistent for every split of a cake', () => {
    const total = 4321
    for (let left = 0; left <= total; left++) {
      const r = judgeCut(left, total - left)
      expect(r.leftPct + r.rightPct).toBe(100)
      if (r.exact) {
        expect(r.tilt).toBe(0)
      } else {
        // The scale always tips towards the side with more pixels, never away from it.
        expect(Math.sign(r.tilt)).toBe(r.heavier === 'left' ? -1 : 1)
        // The displayed numbers never contradict the heavier side.
        if (r.heavier === 'left') expect(r.leftPct).toBeGreaterThanOrEqual(r.rightPct)
        else expect(r.rightPct).toBeGreaterThanOrEqual(r.leftPct)
        if (r.leftPct === 50) expect(r.headline).toBe('Almost 50/50')
      }
      if (r.headline.startsWith('Perfect')) expect(r.left).toBe(r.right)
    }
  })
})

describe('result texts', () => {
  it('shows an ordinary split as two numbers, with the heavier side and the counts behind "How it\'s scored"', () => {
    const r = judgeCut(1487, 3176)
    expect(splitLabel(r)).toBe('32 / 68')
    expect(scoringDetail(r)).toBe('The right half is heavier. Left half: 1487 pixels. Right half: 3176 pixels.')
    expect(resultSentence(r)).toBe('You cut 32/68, the right half is heavier: 3176 pixels against 1487.')
  })

  it('names the heavier side next to "Almost 50/50" and keeps only the counts behind "How it\'s scored"', () => {
    expect(splitLabel(judgeCut(499, 501))).toBe('Almost 50/50 · right heavier')
    expect(splitLabel(judgeCut(501, 499))).toBe('Almost 50/50 · left heavier')
    expect(scoringDetail(judgeCut(499, 501))).toBe('Left half: 499 pixels. Right half: 501 pixels.')
    expect(resultSentence(judgeCut(501, 499))).toBe('You cut almost 50/50, the left half is heavier: 501 pixels against 499.')
  })

  it('calls only exactly equal halves "Perfect 50/50"', () => {
    const r = judgeCut(2400, 2400)
    expect(splitLabel(r)).toBe('Perfect 50/50')
    expect(scoringDetail(r)).toBe('Both halves: 2400 pixels.')
    expect(resultSentence(r)).toBe('You cut a perfect 50/50: both halves have 2400 pixels.')
    for (let left = 0; left <= 300; left++) {
      const res = judgeCut(left, 300 - left)
      expect(splitLabel(res).startsWith('Perfect')).toBe(res.exact)
      // The split label never contradicts the tilt: it names the heavier side or shows its larger number.
      if (res.almost) expect(splitLabel(res)).toContain(`${res.heavier} heavier`)
    }
  })

  it('reads each result as one sentence', () => {
    for (const [l, r] of [
      [1487, 3176],
      [499, 501],
      [2400, 2400],
    ] as const) {
      const s = resultSentence(judgeCut(l, r))
      expect(s.match(/[.!?]/g)?.length).toBe(1)
      expect(s.endsWith('.')).toBe(true)
    }
  })
})

describe('leftPercent', () => {
  it('always sums to 100 with its complement and is symmetric', () => {
    for (let total = 1; total <= 400; total++) {
      for (let left = 0; left <= total; left++) {
        const a = leftPercent(left, total)
        const b = leftPercent(total - left, total)
        expect(a + b).toBe(100)
      }
    }
  })

  it('rounds half to even', () => {
    expect(leftPercent(101, 200)).toBe(50) // 50.5 -> 50
    expect(leftPercent(103, 200)).toBe(52) // 51.5 -> 52
    expect(leftPercent(97, 200)).toBe(48) // 48.5 -> 48
    expect(leftPercent(1, 3)).toBe(33)
    expect(leftPercent(2, 3)).toBe(67)
  })
})

describe('tiltStep', () => {
  it('maps the percentage difference to fixed steps', () => {
    expect(tiltStep(0, true)).toBe(0)
    expect(tiltStep(0, false)).toBe(1)
    expect(tiltStep(2, false)).toBe(1)
    expect(tiltStep(4, false)).toBe(1)
    expect(tiltStep(6, false)).toBe(2)
    expect(tiltStep(20, false)).toBe(2)
    expect(tiltStep(22, false)).toBe(3)
    expect(tiltStep(100, false)).toBe(3)
  })

  it('uses bands that agree with the tilt', () => {
    expect(judgeCut(49, 51).band).toBe('great')
    expect(judgeCut(48, 52).band).toBe('average')
    expect(judgeCut(40, 60).band).toBe('average')
    expect(judgeCut(39, 61).band).toBe('terrible')
  })
})

describe('reaction lines', () => {
  it('has at least five lines per band', () => {
    expect(LINES.great.length).toBeGreaterThanOrEqual(5)
    expect(LINES.average.length).toBeGreaterThanOrEqual(5)
    expect(LINES.terrible.length).toBeGreaterThanOrEqual(5)
  })

  it('never mentions the stamp: ROTTED belongs to a lost match, not a cut', () => {
    for (const line of Object.values(LINES).flat()) expect(line.toLowerCase()).not.toContain('rotted')
  })

  it('is deterministic for a key', () => {
    const r = judgeCut(10, 30)
    expect(reactionLine(r, 'x')).toBe(reactionLine(r, 'x'))
  })
})
