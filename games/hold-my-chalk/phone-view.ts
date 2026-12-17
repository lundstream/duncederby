/**
 * Hold My Chalk's input screens as pure functions of the participant's own state: the headline (the
 * largest text), the lines under it, and what the screen offers. DOM-free, so the rules are unit
 * tested (phone-view.test.ts).
 */
import type { LockState } from '../../client/src/kit/contract.ts'

export interface InputScreen {
  /** The largest text: what to do or what just happened. */
  headline: string[]
  /** Smaller lines under the headline. */
  lines: string[]
  /** The Stop control is offered. */
  stop: boolean
  /** The chalk is drawn while it is on view: only before a press. */
  chalk: boolean
  /** The round just started on this phone: the headline sits on a bright band. */
  cue: boolean
  /** Show a clock: never in this game (kept for the shape every input screen has). */
  clock: boolean
}

export interface InputLocal {
  lock: LockState
  /** The phone's own start cue is showing. */
  cue?: boolean
  /** The phone's own clock reached zero: pressing is over. */
  timeUp?: boolean
  /** Lines the foundation needs shown (a lost connection). */
  notes?: string[]
  /** No clock (solo play). */
  untimed?: boolean
  /** The round is revealed on a TV (a Party room). */
  tv?: boolean
  /** After a reload in the middle of the round: the chalk had already rolled past the edge by then. */
  pastEdge?: boolean
}

/** The phone (and solo) while the participant's round is open. */
export function inputScreen(local: InputLocal, intro: string): InputScreen {
  const notes = local.notes ?? []
  // This game shows no countdown: the chalk is the clock.
  const base = { stop: false, chalk: false, cue: false, clock: false }
  if (local.lock === 'locked') {
    const where = local.untimed ? 'Your stop is in.' : local.tv ? 'Look at the TV.' : 'Wait for the reveal.'
    return { ...base, headline: ['Stopped.'], lines: [where, ...notes] }
  }
  if (local.lock === 'sending') return { ...base, headline: ['Stopping'], lines: notes.length ? notes : ['Keep this page open.'] }
  if (local.lock === 'failed') return { ...base, headline: ['Too late'], lines: ['Your stop did not count.', ...notes] }
  // At the clock's zero (kept, though not shown) the phone stops taking a press: the server would refuse it.
  if (local.timeUp) return { ...base, headline: ['Time is up'], lines: ['No stop this round.', ...notes] }
  if (local.pastEdge)
    return {
      ...base,
      stop: true,
      headline: ['Gone over'],
      lines: [intro, 'It went over the edge', 'while the page reloaded.', ...notes].filter(Boolean),
    }
  const lines = [intro, 'Near the edge. Not over it.', ...notes].filter(Boolean)
  return { ...base, stop: true, chalk: true, cue: !!local.cue, headline: ['Stop it!'], lines }
}

/** The organizer's pad on the control page: one headline, the same steps. */
export function padScreen(local: { lock: LockState; timeUp: boolean }): { headline: string; stop: boolean; chalk: boolean } {
  if (local.lock === 'locked') return { headline: 'Stopped.', stop: false, chalk: false }
  if (local.lock === 'sending') return { headline: 'Stopping', stop: false, chalk: false }
  if (local.lock === 'failed') return { headline: 'Too late', stop: false, chalk: false }
  if (local.timeUp) return { headline: 'Time is up', stop: false, chalk: false }
  return { headline: 'Stop it!', stop: true, chalk: true }
}
