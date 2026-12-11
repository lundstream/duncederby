/**
 * Solo play: one player works through a game's list of steps (the game's `steps`). Pure rules,
 * shared by the server and the tests; the server is the only place that decides which date it is.
 *
 * - A step can be resumed until it is finished.
 * - The first step is open at once.
 * - Finishing a step opens the next one on the next calendar date in the configured time zone
 *   (TIME_ZONE): a date starts at midnight there, so a daylight-saving day still counts as one date.
 * - Finishing a practice step opens the next one at once.
 */

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Whether the runtime knows an IANA time zone. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** Whole calendar days from date `a` to date `b` (both YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string): number => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number]
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((ms(b) - ms(a)) / 86_400_000)
}

/** The date after `date` (YYYY-MM-DD). */
export function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

export type StepStatus = 'open' | 'started' | 'finished' | 'locked'

export interface StepAttempt {
  /** The calendar date the step was finished on, or null while it is started. */
  finishedDate: string | null
}

export interface StepState {
  status: StepStatus
  /** For a locked step whose previous step is finished: the date it opens. */
  opensOn: string | null
}

/** Every step's state for one player on `today`, given the player's attempts by step index. */
export function stepStates(steps: ReadonlyArray<{ practice?: boolean }>, attempts: ReadonlyMap<number, StepAttempt>, today: string): StepState[] {
  return steps.map((_, i) => {
    const mine = attempts.get(i)
    if (mine) return { status: mine.finishedDate ? 'finished' : 'started', opensOn: null }
    if (i === 0) return { status: 'open', opensOn: null }
    const prev = attempts.get(i - 1)
    if (!prev?.finishedDate) return { status: 'locked', opensOn: null }
    if (steps[i - 1]?.practice) return { status: 'open', opensOn: null }
    return daysBetween(prev.finishedDate, today) >= 1 ? { status: 'open', opensOn: null } : { status: 'locked', opensOn: nextDate(prev.finishedDate) }
  })
}
