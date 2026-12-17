/**
 * What the host's phone offers and says, as pure functions of its snapshot (host-view.test.ts). A playing
 * host has every player's screens (points-view.ts); one who runs the show without a seat gets a few
 * of its own here. Neither ever lists everyone's results: those are on the TV.
 */
import type { Snapshot } from '@duncederby/shared/protocol.ts'
import type { GameText, PhoneScreen } from './view.ts'

export interface HostAction {
  kind: 'start' | 'results' | 'next' | 'again'
  label: string
}

/** The one action of the moment; null while a round is open, when there is nothing to do but play. */
export function hostAction(s: Snapshot | null): HostAction | null {
  if (!s?.party?.hosting) return null
  switch (s.phase) {
    case 'lobby':
      return { kind: 'start', label: 'Start game' }
    case 'round-closed':
      return { kind: 'results', label: 'Show results' }
    case 'revealed':
      return { kind: 'next', label: s.game?.points?.reveal?.last ? 'Show final scores' : 'Next round' }
    case 'finished':
      return { kind: 'again', label: 'Play again' }
    default:
      return null
  }
}

/** "Waiting for 2 more players" */
export const shortfall = (missing: number): string => `Waiting for ${missing} more ${missing === 1 ? 'player' : 'players'}`

/** The match on the phone of a host without a seat. `locked` is the live count of entries. */
export function showRunnerScreen(s: Snapshot, locked: number, offline: string[], game: GameText | null): PhoneScreen {
  const g = s.game
  const r = g?.round
  const pv = g?.points
  const w = game?.words
  const text = (headline: string[], ...lines: string[]): PhoneScreen => ({ headline, lines: [...lines, ...offline], scene: { kind: 'text', logo: true } })
  switch (s.phase) {
    case 'round-open':
      if (!r) break
      return {
        headline: [`Round ${r.number}`, `of ${pv?.rounds ?? s.playlist.length}`],
        lines: [`${locked} of ${r.playerCount} ${w?.entered ?? 'in'}`, 'Watch the TV.', ...offline],
        scene: { kind: 'task' },
        clock: true,
      }
    case 'round-closed':
      return text(['Everyone', 'is done'], 'Show the results', 'when you are ready.')
    case 'revealed':
      return text(['Watch', 'the TV'], `Round ${pv?.reveal?.number ?? ''} of ${pv?.rounds ?? ''} is on it.`)
    case 'finished': {
      const end = pv?.end
      if (!end) break
      const head = end.winners.length > 1 ? ['Joint', 'winners'] : [`${end.winners[0] ?? ''}`, 'wins']
      const cap = end.cap ? `${end.cap} wears the cap.` : end.allEqual ? 'Everyone tied: nobody wears the cap.' : 'Shared last place: nobody wears the cap.'
      return text(head, ...(end.winners.length > 1 ? [end.winners.join(', ')] : []), cap)
    }
  }
  return text(["You're", 'hosting'], `Room ${s.room}`)
}
