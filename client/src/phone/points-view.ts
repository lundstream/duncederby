/**
 * The phone in the Points format (the Party preset): what the largest text says at each moment.
 * Pure, so the screens are unit tested (points-view.test.ts). The input of an open round is the
 * game's, as in Elimination.
 */
import type { Snapshot } from '@duncederby/shared/protocol.ts'
import type { Mark } from '../kit/contract.ts'
import type { GameText, PhoneLocal, PhoneScreen } from './view.ts'

/** "1st", "2nd", "3rd", "4th" ... */
export function ordinal(n: number): string {
  const mod100 = n % 100
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
  return `${n}${suffix}`
}

/** "Round 1 of 3": the line over the input of an open round; "Round 1" when the number of rounds is not known. */
export function partyIntro(round: number, rounds: number | null | undefined): string {
  return rounds ? `Round ${round} of ${rounds}` : `Round ${round}`
}

export function pointsScreen(s: Snapshot, local: PhoneLocal, game: GameText | null): PhoneScreen {
  const offline = local.status === 'offline' ? ['Connection lost. Reconnecting.'] : []
  const g = s.game
  // Only a released round has rows, so nobody's entry is compared with anyone's before the reveal.
  const released = g?.points?.reveal?.rows.map((r) => r.entry) ?? []
  const entry = (e: unknown): string => game?.partyEntryText?.(e, released) ?? game?.entryText(e) ?? (e ? 'In' : 'No entry')
  const w = game?.words
  const name = s.you.label
  const party = s.party
  if (party && !party.seated && !g?.points?.you && party.full) {
    return { headline: ['This party', 'is full.'], lines: [`Room ${s.room}`, ...offline], scene: { kind: 'text', logo: true } }
  }
  // Nobody is told that they are in before they have a seat.
  if (party && !party.seated && !g?.points?.you) return { headline: ['Joining'], lines: [`Room ${s.room}`, ...offline], scene: { kind: 'text', logo: true } }
  if (party && (s.phase === 'lobby' || !g)) {
    return {
      headline: ["You're in,", name],
      lines: [
        `${party.pack} · ${party.rounds} ${party.rounds === 1 ? 'round' : 'rounds'}`,
        `${party.host ?? 'The host'} will start on their phone.`,
        ...offline,
      ],
      scene: { kind: 'text', logo: true },
    }
  }
  if (s.phase === 'lobby' || !g) {
    return {
      headline: ["You're in"],
      lines: [`Playing as ${name}`, 'Wait for the organizer', 'to start.', `Room ${s.room}`, ...offline],
      scene: { kind: 'text', logo: true },
    }
  }
  const pv = g.points
  const you = pv?.you ?? null
  const totalLine = you ? `Total ${you.total} · ${ordinal(you.place)}` : null
  if (!you) {
    // Joined after the start: the roster is fixed.
    if (party) {
      const over = s.phase === 'finished'
      return {
        headline: over ? ["You're in,", name] : ['Game in', 'progress.'],
        lines: over ? ['The next game starts soon.', ...offline] : ["You'll play in the next game.", ...offline],
        scene: { kind: 'text', logo: true },
      }
    }
    return {
      headline: ['Watching ·', 'You play', 'next game'],
      lines: [`${pv?.rounds ?? 0} rounds in this game`, ...offline],
      scene: { kind: 'text', logo: true },
    }
  }
  const r = g.round
  switch (s.phase) {
    case 'round-open':
    case 'final-open':
      if (r?.youPlay) return { headline: [], lines: offline, scene: { kind: 'input' }, clock: true }
      return { headline: ['Watch', 'the TV'], lines: [...(totalLine ? [totalLine] : []), ...offline], scene: { kind: 'task' }, clock: true }
    case 'round-closed':
    case 'final-closed':
      // The host is the one the others wait for.
      if (party?.hosting) {
        return {
          headline: ['Everyone', 'is done'],
          lines: [local.locked ? (w?.yoursIn ?? 'Your entry is in.') : (w?.missed ?? 'You made no entry.'), ...(totalLine ? [totalLine] : []), ...offline],
          scene: { kind: 'task' },
        }
      }
      return {
        headline: ['Wait for', 'the reveal'],
        lines: [
          local.locked ? (w?.yoursIn ?? 'Your entry is in.') : (w?.missed ?? 'You made no entry.'),
          'Watch the TV.',
          ...(totalLine ? [totalLine] : []),
          ...offline,
        ],
        scene: { kind: 'task' },
      }
    case 'revealed': {
      const rv = pv?.reveal
      const mine = you.round
      if (!rv || !mine) break
      const marks: Mark[] = mine.entry ? [{ entry: mine.entry, color: 'secondary', label: 'You' }] : []
      const scene = { kind: 'result' as const, marks, others: null, final: false }
      if (!rv.counted) {
        return {
          headline: ['No points', 'this round'],
          lines: [
            `Only ${rv.entries} ${rv.entries === 1 ? 'entry' : 'entries'}: the round needs ${rv.minEntries}.`,
            `You: ${entry(mine.entry)}`,
            ...(totalLine ? [totalLine] : []),
            ...offline,
          ],
          scene,
        }
      }
      if (!mine.entry) return { headline: ['No entry'], lines: ['0 points this round.', ...(totalLine ? [totalLine] : []), ...offline], scene }
      return {
        headline: [`+${mine.points} ${mine.points === '1' ? 'point' : 'points'}`],
        lines: [`You: ${entry(mine.entry)}`, `${ordinal(mine.place ?? 0)} this round`, ...(totalLine ? [totalLine] : []), ...offline],
        scene,
      }
    }
    case 'finished': {
      const end = pv?.end
      if (!end) break
      const won = end.winners.includes(name)
      const lines = [...(totalLine ? [totalLine] : []), ...offline]
      if (end.cap === name) return { headline: ['You wear', 'the cap'], lines: ['Last place.', ...lines], scene: { kind: 'cap' } }
      if (won && end.winners.length > 1)
        return { headline: ['Joint', 'winners'], lines: [end.winners.join(', '), ...lines], scene: { kind: 'text', logo: true } }
      if (won) return { headline: ['You win'], lines, scene: { kind: 'text', logo: true } }
      const head = end.winners.length > 1 ? ['Joint', 'winners'] : [`${end.winners[0] ?? ''}`, 'wins']
      const capLine = end.allEqual
        ? 'Everyone tied: nobody wears the cap.'
        : end.sharedLast
          ? 'Shared last place: nobody wears the cap.'
          : `${end.cap} wears the cap.`
      return { headline: head, lines: [capLine, ...lines], scene: { kind: 'text', logo: true } }
    }
  }
  return { headline: ['Wait for', 'the organizer'], lines: offline, scene: { kind: 'text', logo: true } }
}
