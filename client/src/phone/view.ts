/**
 * What the phone shows, as a pure function of the snapshot and the phone's own state. The largest
 * text on every screen (the headline) says what the player should do or what just happened.
 *
 * While a round the player plays is open, the screen is the game's input (scene `input`); every
 * other moment is the format's (Elimination) screen here, with the game's picture of the task or of
 * the outcome under the headline and the game's words for its entries.
 *
 * Kept free of the DOM so the rules of the phone's screens are unit tested (view.test.ts).
 */
import { type ErrorCode, type Snapshot, tieLine } from '@duncederby/shared/protocol.ts'
import type { ConnectionStatus } from '../common/net.ts'
import type { GameClient, Mark } from '../kit/contract.ts'
import { showRunnerScreen } from './host-view.ts'
import { pointsScreen } from './points-view.ts'

/** What the view needs of the game: its words and how it writes an entry. */
export type GameText = Pick<GameClient, 'words' | 'entryText' | 'partyEntryText'>

export type PhoneScene =
  /** Nothing but text (and the wordmark in the lobby). */
  | { kind: 'text'; logo?: boolean }
  /** The game's input takes the screen. */
  | { kind: 'input' }
  /** The game's picture of the task (watching, or waiting for the reveal). */
  | { kind: 'task' }
  /** The game's picture of the outcome, with these entries marked. */
  | { kind: 'result'; marks: Mark[]; others: Array<{ entry: unknown; advanced: boolean }> | null; final: boolean }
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
}

export interface PhoneLocal {
  status: ConnectionStatus
  error: ErrorCode | null
  /** The player's submission for the open round is locked (acknowledged by the server). */
  locked?: boolean
  /** Entries in the open round so far, for a host who runs a party without a seat. */
  lockedCount?: number
}

export const LATE_HEADLINE = ['Spectating ·', 'You play', 'next game']

const ERRORS: Partial<Record<ErrorCode, string[]>> = {
  'no-room': ['Room not found'],
  replaced: ['Open in', 'another tab'],
  'host-device': ['This browser', 'is the Host'],
  'room-full': ['The room', 'is full'],
  'rate-limited': ['Slow down'],
  'host-phone': ['One moment'],
  'not-trusted': ['Hosting is', 'locked'],
  ended: ['The party', 'is over.'],
}

const ERROR_LINES: Partial<Record<ErrorCode, string[]>> = {
  'no-room': ['Check the link from the stream.'],
  'not-trusted': ['This phone was forgotten,', 'or its time ran out.'],
  ended: ['Thanks for playing.'],
}

/** "Round 2: 4 advance", "Final: you vs the Host", or the game's replay line. */
export function roundIntro(r: { kind: 'qualifying' | 'final'; replay: boolean; number: number; places: number }, game: GameText | null): string {
  if (r.kind === 'final') return 'Final: you vs the Host'
  if (r.replay)
    return `${(game?.words.replay ?? 'Nobody entered · new round')
      .split(' · ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('. ')}.`
  return `Round ${r.number}: ${r.places} advance`
}

export function phoneScreen(s: Snapshot | null, local: PhoneLocal, game: GameText | null): PhoneScreen {
  if (local.status === 'failed') {
    return {
      headline: ERRORS[local.error ?? 'bad-request'] ?? ['Reload', 'the page'],
      lines: ERROR_LINES[local.error ?? 'bad-request'] ?? [],
      scene: { kind: 'text' },
    }
  }
  if (!s) return { headline: ['Joining'], lines: [], scene: { kind: 'text', logo: true } }
  const offline = local.status === 'offline' ? ['Connection lost. Reconnecting.'] : []
  if (s.party?.hosting && !s.game?.points?.you) return showRunnerScreen(s, local.lockedCount ?? 0, offline, game)
  if (s.format === 'points') return pointsScreen(s, local, game)
  const g = s.game
  const status = s.you.status
  const entry = (e: unknown): string => game?.entryText(e) ?? (e ? 'In' : 'Missed')
  const w = game?.words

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
  const lastLine = last ? `${w?.yourLast ?? 'Your last round'}: ${entry(last.entry)}` : null

  switch (s.phase) {
    case 'round-open':
    case 'final-open': {
      if (r?.youPlay) return { headline: [], lines: offline, scene: { kind: 'input' }, clock: true }
      const title = r?.kind === 'final' ? ['Final'] : ['You are out']
      const sub = r?.kind === 'final' ? ['Host vs Challenger', 'Watch the stream.'] : [`Spectating · ${left}`, 'Watch the stream.']
      return { headline: title, lines: [...sub, ...(lastLine ? [lastLine] : []), ...offline], scene: { kind: 'task' }, clock: true }
    }
    case 'round-closed':
    case 'final-closed': {
      const mine = r?.youPlay
        ? local.locked
          ? [w?.yoursIn ?? 'Your entry is in.']
          : ['You missed this one.']
        : [status === 'out' ? `You are out · ${left}` : '']
      return {
        headline: ['Wait for', 'the reveal'],
        lines: [...mine.filter(Boolean), 'The Host reveals it.', ...offline],
        scene: { kind: 'task' },
      }
    }
    case 'revealed': {
      const rv = g.reveal
      if (!rv) break
      const marks: Mark[] = []
      if (rv.you?.entry) marks.push({ entry: rv.you.entry, color: 'secondary', label: 'You' })
      if (rv.host) marks.push({ entry: rv.host, color: 'primary', label: 'Host', raise: 6 })
      const result: PhoneScene = { kind: 'result', marks, others: rv.lines, final: false }
      const hostLine = `Host: ${entry(rv.host)}`
      const tie = rv.tie ? [tieLine(rv.tie)] : []
      if (rv.replay) {
        const words = game?.words.replay ?? 'Nobody entered · new round'
        const [a, b] = words.split(' · ')
        return { headline: b ? [`${a} ·`, b] : [words], lines: ['Nobody is out.', 'Get ready.', ...offline], scene: { kind: 'text', logo: true } }
      }
      if (rv.you) {
        const yours = `You: ${entry(rv.you.entry)}`
        if (rv.you.advanced) {
          const next = rv.next === 'final' ? ['You meet the Host', 'in the final.'] : [`${rv.remaining} left. Next round soon.`]
          return { headline: ['You advance'], lines: [yours, hostLine, ...next, ...offline], scene: result, stamp: rv.hostSaved }
        }
        const why = !rv.you.entry ? (w?.missed ?? 'You made no entry.') : rv.you.drawn === 'lost' ? 'You lost the draw.' : `${rv.advancing} advance.`
        return { headline: ['You are out'], lines: [yours, why, hostLine, ...tie, ...offline], scene: result, stamp: rv.hostSaved }
      }
      const head = rv.next === 'final' ? ['Challenger', 'found'] : [`${rv.advancing} advance`]
      return {
        headline: head,
        lines: [hostLine, `Spectating · ${rv.remaining} left`, ...(lastLine ? [lastLine] : []), ...offline],
        scene: result,
        stamp: rv.hostSaved,
      }
    }
    case 'finished': {
      const f = g.final
      if (!f) break
      const marks: Mark[] = []
      if (status === 'challenger' && f.challenger) marks.push({ entry: f.challenger, color: 'secondary', label: 'You' })
      if (f.host) marks.push({ entry: f.host, color: 'primary', label: 'Host', raise: 6 })
      const scene: PhoneScene = { kind: 'result', marks, others: null, final: true }
      const scores = [`Host: ${entry(f.host)}`, `Challenger: ${entry(f.challenger)}`]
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
