import { describe, expect, it } from 'vitest'
import { daysBetween, localDate, nextDate, type StepAttempt, stepStates } from './solo.ts'

const TZ = 'Europe/Stockholm'

describe('solo dates', () => {
  it('counts a date from midnight in the configured time zone', () => {
    // 23:30 UTC on 10 December is 00:30 on 11 December in Stockholm (UTC+1 in winter).
    expect(localDate(new Date('2026-12-10T23:30:00Z'), TZ)).toBe('2026-12-11')
    expect(localDate(new Date('2026-12-10T22:59:00Z'), TZ)).toBe('2026-12-10')
    expect(localDate(new Date('2026-12-10T23:30:00Z'), 'UTC')).toBe('2026-12-10')
  })

  it('counts a daylight-saving day as one date', () => {
    // 29 March 2026 has 23 hours in Stockholm.
    expect(daysBetween('2026-03-28', '2026-03-29')).toBe(1)
    expect(daysBetween('2026-03-29', '2026-03-30')).toBe(1)
    expect(localDate(new Date('2026-03-29T22:30:00Z'), TZ)).toBe('2026-03-30')
    expect(nextDate('2026-12-31')).toBe('2027-01-01')
  })
})

describe('solo steps', () => {
  const steps = [{}, {}, {}]
  const done = (d: string): StepAttempt => ({ finishedDate: d })
  const started: StepAttempt = { finishedDate: null }

  it('opens the first step at once and keeps the rest locked', () => {
    expect(stepStates(steps, new Map(), '2026-12-11').map((s) => s.status)).toEqual(['open', 'locked', 'locked'])
  })

  it('lets an unfinished step be resumed', () => {
    expect(stepStates(steps, new Map([[0, started]]), '2026-12-11')[0]?.status).toBe('started')
  })

  it('opens the next step on the next calendar date, never the same date', () => {
    const a = new Map([[0, done('2026-12-11')]])
    expect(stepStates(steps, a, '2026-12-11')[1]).toEqual({ status: 'locked', opensOn: '2026-12-12' })
    expect(stepStates(steps, a, '2026-12-12')[1]).toEqual({ status: 'open', opensOn: null })
    expect(stepStates(steps, a, '2026-12-20')[1]?.status).toBe('open')
    // Step 3 waits for step 2.
    expect(stepStates(steps, a, '2026-12-20')[2]?.status).toBe('locked')
  })

  it('opens the first real step at once after the practice', () => {
    const withPractice = [{ practice: true }, {}, {}]
    const a = new Map([[0, done('2026-12-11')]])
    expect(stepStates(withPractice, a, '2026-12-11').map((s) => s.status)).toEqual(['finished', 'open', 'locked'])
  })
})
