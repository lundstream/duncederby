/**
 * What the Host's control page shows and offers, as pure functions of its snapshot. Kept free of
 * the DOM so the rules are unit tested (view.test.ts). The Host's own entry is the round's game
 * input on the pad (see the game's client part).
 */
import { showsCountdown } from '@duncederby/shared/game/contract.ts'
import { type ControlSnapshot, type ErrorCode, roundTitle, viewersLine } from '@duncederby/shared/protocol.ts'
import type { GameClient } from '../kit/contract.ts'

export type ActionKind = 'start' | 'reveal' | 'next' | 'play-again'

export interface ControlAction {
  kind: ActionKind
  label: string
  /** The desktop key for it: the space bar reveals and moves on; Enter starts and plays again. */
  key: 'Space' | 'Enter'
}

type Words = (Pick<GameClient, 'words'> & Partial<Pick<GameClient, 'facts'>>) | null

/** The one action of the moment, or null while a round is open (the Host can only play). */
export function controlAction(s: ControlSnapshot | null, game: Words = null): ControlAction | null {
  if (!s) return null
  switch (s.phase) {
    case 'lobby':
      return { kind: 'start', label: 'Start', key: 'Enter' }
    case 'round-closed':
    case 'final-closed':
      return { kind: 'reveal', label: 'Reveal', key: 'Space' }
    case 'revealed': {
      const pr = s.game?.points?.reveal
      if (pr) return { kind: 'next', label: pr.last ? 'Final standings' : 'Next round', key: 'Space' }
      const rv = s.game?.reveal
      const label = rv?.next === 'final' ? 'Final' : rv?.replay ? (game?.words.replayShort ?? 'New round') : 'Next round'
      return { kind: 'next', label, key: 'Space' }
    }
    case 'finished':
      return { kind: 'play-again', label: 'Play again', key: 'Enter' }
    default:
      return null
  }
}

/** A one-line description of the current state for the control page. */
export function controlStatus(s: ControlSnapshot | null, timeLeftMs: number, lockedCount: number, game: Words = null): string {
  if (!s) return 'Connecting'
  const w = game?.words
  const g = s.game
  const r = g?.round
  if (s.format === 'points') {
    const pv = g?.points
    if (s.phase === 'lobby') return s.viewersJoined > 0 ? 'Lobby. Start when everyone is in.' : 'Lobby. Waiting for players to join.'
    if (s.phase === 'revealed' && pv?.reveal) {
      const rv = pv.reveal
      return rv.counted
        ? `Round ${rv.number} revealed. ${rv.last ? 'The final standings are next.' : 'Next round when you are ready.'}`
        : `Round ${rv.number}: ${rv.entries} ${rv.entries === 1 ? 'entry' : 'entries'}, no points.`
    }
    if (s.phase === 'finished' && pv?.end) {
      const e = pv.end
      const win = e.winners.length > 1 ? `Joint winners: ${e.winners.join(', ')}.` : `${e.winners[0]} wins.`
      return `${win} ${e.cap ? `${e.cap} wears the cap.` : e.allEqual ? 'Everyone tied: nobody wears the cap.' : 'Shared last place: nobody wears the cap.'}`
    }
  }
  switch (s.phase) {
    case 'lobby':
      return s.viewersJoined > 0 ? 'Lobby. Start when Chat is in.' : 'Lobby. Waiting for Chat to join.'
    case 'round-open':
    case 'final-open':
      if (!r) return ''
      // A game without a public countdown has none here either: the clock runs all the same.
      return `${roundTitle(r)} is open · ${showsCountdown(game?.facts) ? `${Math.ceil(timeLeftMs / 1000)} s · ` : ''}${lockedCount} of ${r.playerCount} ${w?.entered ?? 'in'}`
    case 'round-closed':
    case 'final-closed':
      if (!r) return ''
      return `${roundTitle(r)}: the ${w?.entries ?? 'entries'} are in. Reveal when you are ready.`
    case 'revealed': {
      const rv = g?.reveal
      if (!rv) return ''
      const replay = (w?.replay ?? 'Nobody entered · new round').split(' · ')
      const head = rv.replay
        ? `${(replay[0] ?? '').toLowerCase()}, a ${replay[1]?.replace(/^new /, 'new ') ?? 'new round'} is next`
        : rv.next === 'final'
          ? 'the Challenger is found'
          : `${rv.advancing} advance`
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

/** Whether the Host's own input (the round's game on the pad) shows: only while a round is open. */
export function inputOpen(s: ControlSnapshot | null): boolean {
  const r = s?.game?.round
  return !!s && !!r && r.open && s.hostPlays && (s.phase === 'round-open' || s.phase === 'final-open')
}

/**
 * A Party room's counts. The live count is of the phones that joined: it never holds the organizer, so
 * with an organizer who plays it is "other players". Who plays in this game is the released roster (the
 * standings), which holds everyone.
 */
function partyCounts(s: ControlSnapshot, joined: number, bots: number): string {
  const players = (n: number, other = ''): string => `${n} ${other}${n === 1 ? 'player' : 'players'}`
  const test = (n: number): string => (n > 0 ? ` · ${n} test ${n === 1 ? 'bot' : 'bots'}` : '')
  const late = s.lateViewers > 0 ? ` ${s.lateViewers} joined late and ${s.lateViewers === 1 ? 'plays' : 'play'} next game.` : ''
  const roster = s.phase === 'lobby' ? 0 : (s.game?.points?.standings.length ?? 0)
  const inGame = roster ? ` This game: ${players(roster)}${s.hostPlays ? ', you included' : ''}${test(s.game?.bots ?? 0)}.` : ''
  return `Connected: ${players(joined, s.hostPlays ? 'other ' : '')}${test(bots)}.${inGame}${late}`
}

/** "8 viewers · 7 test bots" (and who joined late), from the live counts; players in a Party room. */
export function controlCounts(s: ControlSnapshot | null, viewers: number, bots: number): string {
  if (!s) return ''
  if (s.format === 'points') return partyCounts(s, viewers, bots)
  const late = s.lateViewers > 0 ? ` ${s.lateViewers} joined late and ${s.lateViewers === 1 ? 'plays' : 'play'} next game.` : ''
  const g = s.game
  const inGame = g && s.phase !== 'lobby' ? ` This game: ${viewersLine(g.n, g.bots)}.` : ''
  return `Connected: ${viewersLine(viewers, bots)}.${inGame}${late}`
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
    case 'no-game':
      return 'The game this room plays is not on the server any more. Create a new room.'
    case 'rate-limited':
      return 'Too many messages. Wait a moment.'
    default:
      return 'Something went wrong. Reload the page.'
  }
}
