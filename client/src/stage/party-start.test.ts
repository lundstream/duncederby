/** The words of a TV before a party's first round: as agreed, and without a word of the Stream or of a developer. */
import type { PartyLobby } from '@duncederby/shared/protocol.ts'
import { describe, expect, it } from 'vitest'
import { describeLobby, describeWaiting, joinAddress, lobbyWords, setupAddress, WAITING } from './party-start.ts'

const FORBIDDEN = /\b(chat|viewers?|OBS|browser source|presets?|advanc\w*|eliminat\w*|surviv\w*|challengers?|rehearsal|measured)\b/i

function lobby(names: string[], o: Partial<PartyLobby> = {}): PartyLobby {
  const seats = Array.from({ length: 8 }, (_, i) => (names[i] ? { label: names[i] as string, host: i === 0 && o.host !== null } : null))
  return { pack: 'Quick Derby', rounds: 3, min: 3, max: 8, seated: names.length, missing: Math.max(0, 3 - names.length), host: names[0] ?? null, seats, ...o }
}

describe('a TV that waits to be set up', () => {
  it('says what the host does and what everyone else does', () => {
    expect(describeWaiting({ origin: 'play.example.com', code: '742619', qr: null })).toBe(
      'Host, scan first. Scan with your phone to set up this screen. Or open play.example.com/pair and enter 742 619. Everyone else, wait for the join code.',
    )
    expect(describeWaiting({ origin: 'play.example.com', code: null, qr: null })).toBe('This code expired.')
    expect([WAITING.again, WAITING.cancel]).toEqual(['Get a new code', 'Cancel'])
  })

  it('puts only addresses in its codes: the screen, and the room', () => {
    expect(setupAddress('https://play.example.com', '074261')).toBe('https://play.example.com/pair/074261')
    expect(joinAddress('https://play.example.com', 'NNLR')).toBe('https://play.example.com/NNLR')
  })
})

describe('the lobby on the TV', () => {
  it('with three players', () => {
    const w = lobbyWords(lobby(['Mia', 'Sam', 'Bo']), 'play.example.com')
    expect(w).toEqual({
      title: 'Join the party',
      scan: 'Scan to play',
      go: 'Or go to',
      address: 'play.example.com',
      enter: 'and enter',
      pack: 'Quick Derby · 3 rounds',
      count: '3 of 8 players',
      full: null,
      missing: null,
      host: 'Mia starts the game on their phone.',
      roster: ['Mia · Host', 'Sam', 'Bo', null, null, null, null, null],
    })
  })

  it('below three says how many are missing; without a seated host it says "The host"', () => {
    expect(lobbyWords(lobby(['Mia']), '').missing).toBe('Waiting for 2 more players')
    expect(lobbyWords(lobby(['Mia', 'Sam']), '').missing).toBe('Waiting for 1 more player')
    expect(lobbyWords(lobby(['Sam', 'Bo', 'Cid'], { host: null }), '')).toMatchObject({
      host: 'The host starts the game on their phone.',
      roster: ['Sam', 'Bo', 'Cid', null, null, null, null, null],
    })
  })

  it('full: says so, and no longer tells anyone to join', () => {
    const full = lobby(['Mia', 'Sam', 'Bo', 'Cid', 'Dan', 'Eva', 'Fia', 'Gus'])
    expect(lobbyWords(full, 'play.example.com').full).toBe('All 8 seats taken.')
    const said = describeLobby(full, 'play.example.com', 'NNLR')
    expect(said).toContain('All 8 seats taken.')
    expect(said).not.toContain('Scan to play')
  })

  it('never uses a word of the Stream or a developer', () => {
    for (const p of [lobby([]), lobby(['Mia']), lobby(['Mia', 'Sam', 'Bo']), lobby(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])])
      expect(describeLobby(p, 'play.example.com', 'NNLR')).not.toMatch(FORBIDDEN)
  })
})
