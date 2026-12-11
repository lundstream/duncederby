/**
 * The privilege reveal: when the Host is saved by streamer privilege, the stage explains why, in
 * sequence: the Host's cut, then the cut of the last viewer who advanced, then the stamp. On the
 * first save of a game it adds what the save changes: a tie in the final now goes to the Challenger.
 *
 * The ordering comes from the pixel counts (the rules engine compared deviations in pixels). When
 * the two rounded splits look the same (the same distance from 50/50 in whole percent, or both
 * "Almost 50/50"), the splits would not show why one advanced and the other did not, so each side
 * shows its exact margin in pixels instead. A Host who missed shows "Host missed the cut" and no split.
 *
 * DOM-free, so it is unit tested (privilege.test.ts).
 */
import { judgeCut } from '@duncederby/shared/half-baked/scoring.ts'
import type { CutView, PublicReveal } from '@duncederby/shared/protocol.ts'
import { deviation } from '@duncederby/shared/rules/cut.ts'
import { splitShort } from '../common/split.ts'

export interface PrivilegeStepText {
  /** "Host", or "Last in" ("Challenger" in the round that decides the Challenger). */
  label: string
  /** "44/56", "Off by 18 px", or "Missed the cut". */
  value: string
  missed: boolean
}

export interface PrivilegeSequence {
  host: PrivilegeStepText
  lastIn: PrivilegeStepText
  /** The rounded splits looked the same: both values are exact pixel margins. */
  exact: boolean
  /** On the first save of a game. */
  note: string | null
}

export const FIRST_SAVE_NOTE = 'A tie in the final now goes to the Challenger.'
export const STAMP_LINES = ['SAVED BY', 'STREAMER PRIVILEGE'] as const

/** Time between the steps of the sequence. */
export const STEP_MS = 1500

/**
 * Which steps are showing `ageMs` after the reveal: 1 the Host's cut, 2 also the last advancing
 * viewer's, 3 also the stamp, 4 also the note (first save only).
 */
export function privilegeStep(ageMs: number): 1 | 2 | 3 | 4 {
  if (ageMs < STEP_MS) return 1
  if (ageMs < 2 * STEP_MS) return 2
  if (ageMs < 3 * STEP_MS) return 3
  return 4
}

/** Distance from 50/50 in whole displayed percent (0 for "Almost 50/50" and "Perfect 50/50"). */
function shownDistance(cut: CutView): number {
  const r = judgeCut(cut.left, cut.right)
  return Math.abs(r.leftPct - r.rightPct)
}

export function privilegeSequence(
  rv: Pick<PublicReveal, 'hostSaved' | 'host' | 'lastAdvancing' | 'hostSaves'> & { next?: PublicReveal['next'] },
): PrivilegeSequence | null {
  if (!rv.hostSaved || !rv.lastAdvancing) return null
  const last = rv.lastAdvancing
  const note = rv.hostSaves === 1 ? FIRST_SAVE_NOTE : null
  const lastLabel = rv.next === 'final' ? 'Challenger' : 'Last in'
  if (!rv.host) {
    return {
      host: { label: 'Host', value: 'Missed the cut', missed: true },
      lastIn: { label: lastLabel, value: splitShort(last), missed: false },
      exact: false,
      note,
    }
  }
  const exact = shownDistance(rv.host) === shownDistance(last)
  const value = (c: CutView): string => (exact ? `Off by ${deviation(c)} px` : splitShort(c))
  return {
    host: { label: 'Host', value: value(rv.host), missed: false },
    lastIn: { label: lastLabel, value: value(last), missed: false },
    exact,
    note,
  }
}

/** The words of the sequence in order, for the screen reader and the browser checks. */
export function privilegeWords(seq: PrivilegeSequence, step: number): string[] {
  const words = [seq.host.missed ? 'Host missed the cut' : `Host ${seq.host.value}`]
  if (step >= 2) words.push(`${seq.lastIn.label} ${seq.lastIn.value}`)
  if (step >= 3) words.push('Saved by streamer privilege')
  if (step >= 4 && seq.note) words.push(seq.note)
  return words
}
