/**
 * What the phone shows, as a pure function of the snapshot and the phone's own state. The largest
 * text on every screen (the headline) says what the player should do or what just happened.
 *
 * Kept free of the DOM so the rules of the phone's screens are unit tested (view.test.ts).
 */
import { type CutView, type ErrorCode, type Snapshot, tieLine } from '@duncederby/shared/protocol.ts'
import type { ConnectionStatus, CutState } from '../common/net.ts'
import { splitText } from '../common/split.ts'

export type PhoneScene =
  /** Nothing but text (and the wordmark in the lobby). */
  | { kind: 'text'; logo?: boolean }
  /** The cake on its plate, to aim and cut (or to watch the round). */
  | { kind: 'cut'; interactive: boolean }
  /** A settled reveal: the cake with lines. */
  | {
      kind: 'lines'
      cakeSeed: number
      host: CutView | null
      you: CutView | null
      others: Array<{ position: number; advanced: boolean }> | null
      final: boolean
    }
  /** The Challenger lost the final: the dunce cap. */
  | { kind: 'cap' }

export interface PhoneScreen {
  /** The largest text: what to do or what just happened. One to three lines. */
  headline: string[]
  /** Smaller lines under the headline. */
  lines: string[]
  scene: PhoneScene
  /** The "Saved by streamer privilege" stamp, in small. */
  stamp?: boolean
  /** Show the round clock. */
  clock?: boolean
  /** The Confirm button (after aiming). */
  confirm?: boolean
  /** The round just started on this phone: the headline sits on a bright band. */
  cue?: boolean
}

export interface PhoneLocal {
  status: ConnectionStatus
  error: ErrorCode | null
  cut: CutState
  /** The player has aimed and released: the cut waits for Confirm. */
  aimed: boolean
  /** The phone's own start cue is showing (the first moments of a round it plays). */
  cue?: boolean
  /** The phone's own clock reached zero: confirming is over. */
  timeUp?: boolean
}

export const LATE_HEADLINE = ['Spectating ·', 'You play', 'next game']

const ERRORS: Partial<Record<ErrorCode, string[]>> = {
  'no-room': ['Room not found'],
  replaced: ['Open in', 'another tab'],
  'host-device': ['This browser', 'is the Host'],
  'room-full': ['The room', 'is full'],
  'rate-limited': ['Slow down'],
}

export function phoneScreen(s: Snapshot | null, local: PhoneLocal): PhoneScreen {
  if (local.status === 'failed') {
    return {
      headline: ERRORS[local.error ?? 'bad-request'] ?? ['Reload', 'the page'],
      lines: local.error === 'no-room' ? ['Check the link from the stream.'] : [],
      scene: { kind: 'text' },
    }
  }
  if (!s) return { headline: ['Joining'], lines: [], scene: { kind: 'text', logo: true } }
  const offline = local.status === 'offline' ? ['Connection lost. Reconnecting.'] : []
  const g = s.game
  const status = s.you.status

  if (s.phase === 'lobby' || !g) {
    return { headline: ["You're in"], lines: ['Wait for the Host', 'to start the game.', `Room ${s.room}`, ...offline], scene: { kind: 'text', logo: true } }
  }

  if (status === 'late') {
    const r = g.round
    return {
      headline: LATE_HEADLINE,
      lines: [r?.kind === 'final' ? 'Final: Host vs Challenger' : `${g.remaining} left in the game`, ...offline],
      scene: { kind: 'text', logo: true },
    }
  }

  const r = g.round
  const left = `${g.remaining} left`
  const last = s.you.lastResult
  const lastLine = last ? `Your last cut: ${splitText(last.cut)}` : null

  switch (s.phase) {
    case 'round-open':
    case 'final-open': {
      if (r?.youPlay) {
        const final = r.kind === 'final'
        const intro = final ? 'Final: you vs the Host' : r.replay ? 'Nobody cut. New cake.' : `Round ${r.number}: ${r.places} advance`
        if (local.cut === 'locked')
          return { headline: ['Cut locked'], lines: ['Wait for the reveal.', ...offline], scene: { kind: 'cut', interactive: false }, clock: true }
        if (local.cut === 'sending')
          return {
            headline: ['Sending', 'your cut'],
            lines: offline.length ? offline : ['Keep this page open.'],
            scene: { kind: 'cut', interactive: false },
            clock: true,
          }
        if (local.cut === 'failed')
          return { headline: ['Too late'], lines: ['Your cut did not count.', ...offline], scene: { kind: 'cut', interactive: false }, clock: true }
        // At the visible zero the phone stops taking a confirmation: the server would refuse it.
        if (local.timeUp)
          return { headline: ['Time is up'], lines: ['No cut this round.', ...offline], scene: { kind: 'cut', interactive: false }, clock: true }
        if (local.aimed)
          return {
            headline: ['Tap Confirm'],
            lines: ['Or drag again to move it.', ...offline],
            scene: { kind: 'cut', interactive: true },
            clock: true,
            confirm: true,
          }
        if (local.cue) return { headline: ['Cut now'], lines: [intro, ...offline], scene: { kind: 'cut', interactive: true }, clock: true, cue: true }
        return { headline: ['Drag to aim'], lines: [intro, ...offline], scene: { kind: 'cut', interactive: true }, clock: true }
      }
      const title = r?.kind === 'final' ? ['Final'] : ['You are out']
      const sub = r?.kind === 'final' ? ['Host vs Challenger', 'Watch the stream.'] : [`Spectating · ${left}`, 'Watch the stream.']
      return { headline: title, lines: [...sub, ...(lastLine ? [lastLine] : []), ...offline], scene: { kind: 'cut', interactive: false }, clock: true }
    }
    case 'round-closed':
    case 'final-closed': {
      const mine = r?.youPlay ? (local.cut === 'locked' ? ['Your cut is in.'] : ['You missed this one.']) : [status === 'out' ? `You are out · ${left}` : '']
      return {
        headline: ['Wait for', 'the reveal'],
        lines: [...mine.filter(Boolean), 'The Host reveals it.', ...offline],
        scene: { kind: 'cut', interactive: false },
      }
    }
    case 'revealed': {
      const rv = g.reveal
      if (!rv) break
      const linesScene: PhoneScene = { kind: 'lines', cakeSeed: rv.cakeSeed, host: rv.host, you: rv.you?.cut ?? null, others: rv.lines, final: false }
      const hostLine = `Host: ${splitText(rv.host)}`
      const tie = rv.tie ? [tieLine(rv.tie)] : []
      if (rv.replay) return { headline: ['Nobody cut ·', 'new cake'], lines: ['Nobody is out.', 'Get ready.', ...offline], scene: { kind: 'text', logo: true } }
      if (rv.you) {
        const yours = `You: ${splitText(rv.you.cut)}`
        if (rv.you.advanced) {
          const next = rv.next === 'final' ? ['You meet the Host', 'in the final.'] : [`${rv.remaining} left. Next round soon.`]
          return { headline: ['You advance'], lines: [yours, hostLine, ...next, ...offline], scene: linesScene, stamp: rv.hostSaved }
        }
        const why = !rv.you.cut ? 'You missed the cut.' : rv.you.drawn === 'lost' ? 'You lost the draw.' : `${rv.advancing} advance.`
        return { headline: ['You are out'], lines: [yours, why, hostLine, ...tie, ...offline], scene: linesScene, stamp: rv.hostSaved }
      }
      const head = rv.next === 'final' ? ['Challenger', 'found'] : [`${rv.advancing} advance`]
      return {
        headline: head,
        lines: [hostLine, `Spectating · ${rv.remaining} left`, ...(lastLine ? [lastLine] : []), ...offline],
        scene: linesScene,
        stamp: rv.hostSaved,
      }
    }
    case 'finished': {
      const f = g.final
      if (!f) break
      const scene: PhoneScene = {
        kind: 'lines',
        cakeSeed: f.cakeSeed,
        host: f.host,
        you: status === 'challenger' ? f.challenger : null,
        others: null,
        final: true,
      }
      const scores = [`Host: ${splitText(f.host)}`, `Challenger: ${splitText(f.challenger)}`]
      if (status === 'challenger') {
        if (f.winner === 'challenger') return { headline: ['You win'], lines: ['The Host wears the cap.', ...scores, ...offline], scene }
        if (f.winner === 'host')
          return { headline: ['You wear', 'the cap'], lines: ['The Host wins the final.', ...scores, ...offline], scene: { kind: 'cap' } }
        return { headline: ['Shared win'], lines: ['Nobody wears the cap.', ...scores, ...offline], scene }
      }
      const head = f.winner === 'host' ? ['Host wins'] : f.winner === 'challenger' ? ['Challenger', 'wins'] : ['Shared win']
      const cap = f.capOn === 'host' ? 'The Host wears the cap.' : f.capOn === 'challenger' ? 'The Challenger wears the cap.' : 'Nobody wears the cap.'
      return { headline: head, lines: [cap, ...scores, 'Stay for the next game.', ...offline], scene }
    }
  }
  return { headline: ['Wait for', 'the Host'], lines: offline, scene: { kind: 'text', logo: true } }
}
