/**
 * What the Host's control page shows and offers, as pure functions of its snapshot. Kept free of
 * the DOM so the rules are unit tested (view.test.ts).
 */
import { type ControlSnapshot, type ErrorCode, roundTitle, viewersLine } from '@duncederby/shared/protocol.ts'
import type { CutState } from '../common/net.ts'

export type ActionKind = 'start' | 'reveal' | 'next' | 'play-again'

export interface ControlAction {
  kind: ActionKind
  label: string
  /** The desktop key for it: the space bar reveals and moves on; Enter starts and plays again. */
  key: 'Space' | 'Enter'
}

/** The one action of the moment, or null while a round is open (the Host can only cut). */
export function controlAction(s: ControlSnapshot | null): ControlAction | null {
  if (!s) return null
  switch (s.phase) {
    case 'lobby':
      return { kind: 'start', label: 'Start', key: 'Enter' }
    case 'round-closed':
    case 'final-closed':
      return { kind: 'reveal', label: 'Reveal', key: 'Space' }
    case 'revealed': {
      const rv = s.game?.reveal
      const label = rv?.next === 'final' ? 'Final' : rv?.replay ? 'New cake' : 'Next round'
      return { kind: 'next', label, key: 'Space' }
    }
    case 'finished':
      return { kind: 'play-again', label: 'Play again', key: 'Enter' }
    default:
      return null
  }
}

/** A one-line description of the current state for the control page. */
export function controlStatus(s: ControlSnapshot | null, timeLeftMs: number, cutCount: number): string {
  if (!s) return 'Connecting'
  const g = s.game
  const r = g?.round
  switch (s.phase) {
    case 'lobby':
      return s.viewersJoined > 0 ? 'Lobby. Start when Chat is in.' : 'Lobby. Waiting for Chat to join.'
    case 'round-open':
    case 'final-open':
      if (!r) return ''
      return `${roundTitle(r)} is open · ${Math.ceil(timeLeftMs / 1000)} s · ${cutCount} of ${r.playerCount} cut`
    case 'round-closed':
    case 'final-closed':
      if (!r) return ''
      return `${roundTitle(r)}: the cuts are in. Reveal when you are ready.`
    case 'revealed': {
      const rv = g?.reveal
      if (!rv) return ''
      const head = rv.replay ? 'nobody cut, a new cake is next' : rv.next === 'final' ? 'the Challenger is found' : `${rv.advancing} advance`
      return `Round ${rv.number} revealed: ${head}.${rv.hostSaved ? ' Saved by streamer privilege.' : ''}`
    }
    case 'finished': {
      const f = g?.final
      if (!f) return ''
      const who = f.winner === 'host' ? 'Host wins' : f.winner === 'challenger' ? 'Challenger wins' : 'Shared win'
      const cap = f.capOn === 'host' ? 'You wear the cap.' : f.capOn === 'challenger' ? 'The Challenger wears the cap.' : 'Nobody wears the cap.'
      return `Final: ${who}. ${cap}`
    }
  }
}

/** "8 viewers · 7 test bots" (and who joined late), from the live counts. */
export function controlCounts(s: ControlSnapshot | null, viewers: number, bots: number): string {
  if (!s) return ''
  const late = s.lateViewers > 0 ? ` ${s.lateViewers} joined late and ${s.lateViewers === 1 ? 'plays' : 'play'} next game.` : ''
  const g = s.game
  const inGame = g && s.phase !== 'lobby' ? ` This game: ${viewersLine(g.n, g.bots)}.` : ''
  return `Connected: ${viewersLine(viewers, bots)}.${inGame}${late}`
}

export interface PadScreen {
  headline: string
  interactive: boolean
  confirm: boolean
}

/** The Host's cut pad while a round is open, or null when there is nothing to cut. */
export function padScreen(s: ControlSnapshot | null, local: { cut: CutState; aimed: boolean; timeUp: boolean }): PadScreen | null {
  const r = s?.game?.round
  if (!s || !r || !r.open || (s.phase !== 'round-open' && s.phase !== 'final-open')) return null
  if (local.cut === 'locked') return { headline: 'Cut locked', interactive: false, confirm: false }
  if (local.cut === 'sending') return { headline: 'Sending your cut', interactive: false, confirm: false }
  if (local.cut === 'failed') return { headline: 'Too late', interactive: false, confirm: false }
  if (local.timeUp) return { headline: 'Time is up', interactive: false, confirm: false }
  if (local.aimed) return { headline: 'Tap Confirm', interactive: true, confirm: true }
  return { headline: 'Drag to aim', interactive: true, confirm: false }
}

/** Why the controls cannot be used, for an error from the server. */
export function controlError(error: ErrorCode | null | undefined): string {
  switch (error) {
    case 'no-room':
      return 'This room does not exist any more (rooms expire after 6 hours without activity). Create a new one on /host.'
    case 'not-host':
    case 'revoked':
      return 'These controls are not valid any more: the link was revoked or replaced. Open the newest control link.'
    case 'too-many-controls':
      return 'The controls are open on too many devices. Close one and reload.'
    case 'rate-limited':
      return 'Too many messages. Wait a moment.'
    default:
      return 'Something went wrong. Reload the page.'
  }
}
