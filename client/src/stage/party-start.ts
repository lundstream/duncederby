/**
 * What a TV says before a party's first round: while it waits to be set up, and in the lobby. One place
 * for the words, used by the painted studio, the pixel stage and the screen reader alike, and tested
 * without a browser (party-start.test.ts).
 */
import { displayCodeText, paths, type PartyLobby } from '@duncederby/shared/protocol.ts'
import type { QrMatrix } from '../common/qr.ts'

/** A TV that waits to be set up. `code` is null when the code has expired. */
export interface WaitingView {
  /** The public address without its scheme: "play.example.com". */
  origin: string
  code: string | null
  /** The setup code; null until the encoder is there, and when the code has expired. */
  qr: QrMatrix | null
}

export const WAITING = {
  title: 'Host, scan first',
  scan: 'Scan with your phone to set up this screen.',
  guests: 'Everyone else, wait for the join code.',
  expired: 'This code expired.',
  again: 'Get a new code',
  cancel: 'Cancel',
} as const

/** The typed way in, in pieces so that the address and the code can stand out. */
export const typedWay = (origin: string): { open: string; address: string; enter: string } => ({
  open: 'Or open',
  address: `${origin}${paths.pair()}`,
  enter: 'and enter',
})

/** The address in the setup code, and in the join code. `base` is PUBLIC_URL, or the page's own address without one. */
export const setupAddress = (base: string, code: string): string => `${base}${paths.pair(code)}`
export const joinAddress = (base: string, room: string): string => `${base}${paths.player(room)}`

export function describeWaiting(v: WaitingView): string {
  if (!v.code) return WAITING.expired
  const way = typedWay(v.origin)
  return `${WAITING.title}. ${WAITING.scan} ${way.open} ${way.address} ${way.enter} ${displayCodeText(v.code)}. ${WAITING.guests}`
}

export interface LobbyWords {
  title: string
  scan: string
  /** "Or go to", the address, "and enter". */
  go: string
  address: string
  enter: string
  /** "Quick Derby · 3 rounds" */
  pack: string
  /** "3 of 8 players" */
  count: string
  /** "All 8 seats taken.", and then no code: there is nobody left to scan it. */
  full: string | null
  /** "Waiting for 2 more players", or null when the party can start. */
  missing: string | null
  /** "Mia starts the game on their phone." */
  host: string
  /** The roster by place: "Mia · Host", or null for a free seat. */
  roster: Array<string | null>
}

export function lobbyWords(p: PartyLobby, origin: string): LobbyWords {
  return {
    title: 'Join the party',
    scan: 'Scan to play',
    go: 'Or go to',
    address: origin,
    enter: 'and enter',
    pack: `${p.pack} · ${p.rounds} ${p.rounds === 1 ? 'round' : 'rounds'}`,
    count: `${p.seated} of ${p.max} players`,
    full: p.seated >= p.max ? `All ${p.max} seats taken.` : null,
    missing: p.missing > 0 ? `Waiting for ${p.missing} more ${p.missing === 1 ? 'player' : 'players'}` : null,
    host: `${p.host ?? 'The host'} starts the game on their phone.`,
    roster: p.seats.map((s) => (s ? (s.host ? `${s.label} · Host` : s.label) : null)),
  }
}

export function describeLobby(p: PartyLobby, origin: string, room: string): string {
  const w = lobbyWords(p, origin)
  const names = w.roster.filter((n) => n !== null)
  return [
    w.full ? `Room ${room}. ${w.full}` : `${w.title}. ${w.scan}. ${w.go} ${w.address} ${w.enter} ${room}.`,
    `${w.pack}. ${w.count}${names.length ? `: ${names.join(', ')}` : ''}.`,
    ...(w.missing ? [`${w.missing}.`] : []),
    w.host,
  ].join(' ')
}
