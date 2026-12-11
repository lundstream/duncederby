/**
 * Half Baked's input screens as pure functions of the participant's own state: the headline (the
 * largest text, what to do or what just happened), the lines under it, and what the screen offers.
 * DOM-free, so the rules are unit tested (phone-view.test.ts).
 */
import type { LockState } from '../../client/src/kit/contract.ts'

export interface InputScreen {
  /** The largest text: what to do or what just happened. One or two lines. */
  headline: string[]
  /** Smaller lines under the headline. */
  lines: string[]
  /** The cake can be aimed at. */
  interactive: boolean
  /** The Confirm button (after aiming). */
  confirm: boolean
  /** The round just started on this phone: the headline sits on a bright band. */
  cue: boolean
  /** Show the clock. */
  clock: boolean
}

export interface InputLocal {
  lock: LockState
  /** The player has aimed and released: the cut waits for Confirm. */
  aimed: boolean
  /** The phone's own start cue is showing (the first moments of a round it plays). */
  cue?: boolean
  /** The phone's own clock reached zero: confirming is over. */
  timeUp?: boolean
  /** Lines the foundation needs shown (a lost connection). */
  notes?: string[]
  /** No clock (solo play). */
  untimed?: boolean
}

/** The phone (and solo) while the participant's round is open. */
export function inputScreen(local: InputLocal, intro: string): InputScreen {
  const notes = local.notes ?? []
  const clock = !local.untimed
  const base = { interactive: false, confirm: false, cue: false, clock }
  if (local.lock === 'locked') return { ...base, headline: ['Cut locked'], lines: [local.untimed ? 'Your cut is in.' : 'Wait for the reveal.', ...notes] }
  if (local.lock === 'sending') return { ...base, headline: ['Sending', 'your cut'], lines: notes.length ? notes : ['Keep this page open.'] }
  if (local.lock === 'failed') return { ...base, headline: ['Too late'], lines: ['Your cut did not count.', ...notes] }
  // At the visible zero the phone stops taking a confirmation: the server would refuse it.
  if (local.timeUp) return { ...base, headline: ['Time is up'], lines: ['No cut this round.', ...notes] }
  if (local.aimed) return { ...base, interactive: true, confirm: true, headline: ['Tap Confirm'], lines: ['Or drag again to move it.', ...notes] }
  if (local.cue) return { ...base, interactive: true, cue: true, headline: ['Cut now'], lines: [intro, ...notes] }
  return { ...base, interactive: true, headline: ['Drag to aim'], lines: [intro, ...notes] }
}

/** The Host's cut pad on the control page: one headline, the same steps. */
export function padScreen(local: { lock: LockState; aimed: boolean; timeUp: boolean }): { headline: string; interactive: boolean; confirm: boolean } {
  if (local.lock === 'locked') return { headline: 'Cut locked', interactive: false, confirm: false }
  if (local.lock === 'sending') return { headline: 'Sending your cut', interactive: false, confirm: false }
  if (local.lock === 'failed') return { headline: 'Too late', interactive: false, confirm: false }
  if (local.timeUp) return { headline: 'Time is up', interactive: false, confirm: false }
  if (local.aimed) return { headline: 'Tap Confirm', interactive: true, confirm: true }
  return { headline: 'Drag to aim', interactive: true, confirm: false }
}
