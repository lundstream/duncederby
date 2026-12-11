/**
 * The privilege reveal: when the Host is saved by streamer privilege, the stage explains why, in
 * sequence: the Host's entry, then the entry of the last viewer who advanced, then the stamp. On the
 * first save of a game it adds what the save changes: a tie in the final now goes to the Challenger.
 *
 * The ordering comes from the server's outcomes. The two entries are written by the game's
 * `compare`, which shows why one advanced and the other did not (Half Baked: the short splits, or
 * the exact margins in pixels when the rounded splits look the same). A Host without an entry shows
 * "Host missed the cut" (in the game's word) and nothing invented.
 *
 * DOM-free, so it is unit tested (privilege.test.ts).
 */
import type { PublicReveal } from '@duncederby/shared/protocol.ts'
import type { GameClient } from '../kit/contract.ts'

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
  /** The texts had to be exact to show the difference (Half Baked: pixel margins). */
  exact: boolean
  /** On the first save of a game. */
  note: string | null
}

export const FIRST_SAVE_NOTE = 'A tie in the final now goes to the Challenger.'
export const STAMP_LINES = ['SAVED BY', 'STREAMER PRIVILEGE'] as const

/** Time between the steps of the sequence. */
export const STEP_MS = 1500

/**
 * Which steps are showing `ageMs` after the reveal: 1 the Host's entry, 2 also the last advancing
 * viewer's, 3 also the stamp, 4 also the note (first save only).
 */
export function privilegeStep(ageMs: number): 1 | 2 | 3 | 4 {
  if (ageMs < STEP_MS) return 1
  if (ageMs < 2 * STEP_MS) return 2
  if (ageMs < 3 * STEP_MS) return 3
  return 4
}

type GameParts = Pick<GameClient, 'compare' | 'words'>

export function privilegeSequence(
  rv: Pick<PublicReveal, 'hostSaved' | 'host' | 'lastAdvancing' | 'hostSaves'> & { next?: PublicReveal['next'] },
  game: GameParts | null,
): PrivilegeSequence | null {
  if (!rv.hostSaved || !rv.lastAdvancing || !game) return null
  const last = rv.lastAdvancing
  const note = rv.hostSaves === 1 ? FIRST_SAVE_NOTE : null
  const lastLabel = rv.next === 'final' ? 'Challenger' : 'Last in'
  if (!rv.host) {
    return {
      host: { label: 'Host', value: `Missed the ${game.words.entered}`, missed: true },
      lastIn: { label: lastLabel, value: game.compare(null, last).b, missed: false },
      exact: false,
      note,
    }
  }
  const c = game.compare(rv.host, last)
  return {
    host: { label: 'Host', value: c.a, missed: false },
    lastIn: { label: lastLabel, value: c.b, missed: false },
    exact: c.exact,
    note,
  }
}

/** The words of the sequence in order, for the screen reader and the browser checks. */
export function privilegeWords(seq: PrivilegeSequence, step: number): string[] {
  const words = [seq.host.missed ? `Host ${seq.host.value.charAt(0).toLowerCase()}${seq.host.value.slice(1)}` : `Host ${seq.host.value}`]
  if (step >= 2) words.push(`${seq.lastIn.label} ${seq.lastIn.value}`)
  if (step >= 3) words.push('Saved by streamer privilege')
  if (step >= 4 && seq.note) words.push(seq.note)
  return words
}
