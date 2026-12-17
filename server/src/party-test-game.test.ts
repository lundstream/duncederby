/**
 * Dev's "Test a game": on the "Set up your party" screen a dev server offers one game for 1, 3 or 10
 * rounds in place of the pack, hidden games too (as the Try page does). Play neither offers it nor
 * accepts it. Real HTTP and real sockets; the games folder is the repository's (fixtures may name games).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type DisplayClient, openDisplay, openPartyHost, pagePost, type TrustedPhone, unlockPhone } from '../../scripts/lib/clients.ts'
import { createGameServer, type GameServer } from './app.ts'
import type { AppEnv } from './app-env.ts'
import { DEFAULTS } from './config.ts'
import { TEST_ROUNDS } from './hosting.ts'
import { VISIBILITY_FILE_NAME } from './visibility.ts'

const KEY = 'test-a-game-hosting-key-for-tests'
const ORIGIN = 'https://dev.example.com'
const ws = { transports: ['websocket' as const] }
/** A game this test hides; any game that plays in rooms for points would do. */
const HIDDEN = 'hold-my-chalk'
const SHOWN = 'half-baked'

const servers: GameServer[] = []
const sockets: Array<{ socket: { disconnect(): unknown } }> = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of sockets.splice(0)) s.socket.disconnect()
  for (const s of servers.splice(0)) await s.close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** A server whose data folder shows every game but HIDDEN, as a deploy does with a new game. */
async function start(appEnv: AppEnv): Promise<GameServer> {
  const dir = mkdtempSync(join(tmpdir(), 'dd-test-game-'))
  dirs.push(dir)
  writeFileSync(join(dir, VISIBILITY_FILE_NAME), JSON.stringify({ visible: ['half-baked', 'judge-rule', 'think-alike'] }))
  const s = await createGameServer({ ...DEFAULTS, appEnv, port: 0, host: '127.0.0.1', logDir: dir, organizerToken: KEY, publicUrl: ORIGIN }, { quiet: true })
  servers.push(s)
  return s
}

async function tv(s: GameServer): Promise<string> {
  const d: DisplayClient = await openDisplay(s.url, ws)
  sockets.push(d)
  return d.welcome.state.status === 'waiting' ? d.welcome.state.code : ''
}

const lookup = async (s: GameServer, code: string, phone: TrustedPhone) =>
  (await (await fetch(`${s.url}/api/pair/${code}`, { headers: { Cookie: phone.cookie } })).json()) as Record<string, unknown>
const open = (s: GameServer, code: string, phone: TrustedPhone, test: unknown) =>
  pagePost(s.url, `/api/pair/${code}/open`, { playing: false, name: null, test }, phone)

describe('"Test a game" on dev', () => {
  it('lists every game a party can play, hidden ones marked, and the three lengths', async () => {
    const s = await start('dev')
    const phone = await unlockPhone(s.url, KEY, ORIGIN)
    const found = await lookup(s, await tv(s), phone)
    const tests = found.tests as Array<{ id: string; title: string; hidden: boolean }>
    expect(found.testRounds).toEqual([1, 3, 10])
    expect(tests.find((t) => t.id === HIDDEN)).toMatchObject({ hidden: true })
    expect(tests.find((t) => t.id === SHOWN)).toMatchObject({ hidden: false })
    // Only games that play in rooms for points.
    for (const t of tests) {
      const g = s.games.get(t.id)
      expect(g?.facts.modes).toContain('room')
      expect(g?.facts.formats).toContain('points')
    }
  })

  it('opens a party of one game for 1, 3 or 10 rounds, a hidden one too, and plays it', async () => {
    const s = await start('dev')
    const phone = await unlockPhone(s.url, KEY, ORIGIN)
    for (const rounds of TEST_ROUNDS) {
      const opened = await open(s, await tv(s), phone, { game: HIDDEN, rounds })
      expect(opened.status).toBe(201)
      const room = s.registry.get(String(opened.body.room))
      expect(room?.playlist).toEqual(Array.from({ length: rounds }, () => HIDDEN))
      expect(room?.party?.pack).toBe(s.games.get(HIDDEN)?.facts.title)
      expect(room?.testing).toBe(true)
      expect(room?.mode).toBe('rehearsal')
    }
    // The hidden game starts in a test party: three test bots, then Start.
    const code = await tv(s)
    const opened = await open(s, code, phone, { game: HIDDEN, rounds: 1 })
    const room = s.registry.get(String(opened.body.room))
    expect(room?.addServerBots(3, 100)).toMatchObject({ ok: true })
    const host = await openPartyHost(s.url, String(opened.body.room), phone, ws)
    sockets.push(host)
    expect(room?.start()).toEqual({ ok: true })
    expect(room?.stageSnapshot().game?.round?.game).toBe(HIDDEN)
  })

  it('still keeps a hidden game out of the pack, and refuses what is not a test', async () => {
    const s = await start('dev')
    const phone = await unlockPhone(s.url, KEY, ORIGIN)
    for (const bad of [{ game: HIDDEN, rounds: 2 }, { game: HIDDEN, rounds: '3' }, { game: 'no-such-game', rounds: 3 }, { rounds: 3 }, 'hold-my-chalk']) {
      const r = await open(s, await tv(s), phone, bad)
      expect([JSON.stringify(bad), r.status]).toEqual([JSON.stringify(bad), 400])
    }
    // Without a test the pack is played, as before.
    const plain = await pagePost(s.url, `/api/pair/${await tv(s)}/open`, { playing: false, name: null }, phone)
    expect(plain.status).toBe(201)
    expect(s.registry.get(String(plain.body.room))?.testing).toBe(false)
  })
})

describe('"Test a game" on play', () => {
  it('is never offered and always refused, and the pack opens as before', async () => {
    const s = await start('play')
    const phone = await unlockPhone(s.url, KEY, ORIGIN)
    const code = await tv(s)
    const found = await lookup(s, code, phone)
    expect(found).not.toHaveProperty('tests')
    expect(found).not.toHaveProperty('testRounds')
    expect(JSON.stringify(found)).not.toContain(HIDDEN)
    for (const test of [
      { game: HIDDEN, rounds: 3 },
      { game: SHOWN, rounds: 1 },
    ]) {
      const r = await open(s, code, phone, test)
      expect(r.status).toBe(403)
      expect(r.body.error).toBe('dev-only')
    }
    expect(s.registry.count).toBe(0)
    const plain = await pagePost(s.url, `/api/pair/${code}/open`, { playing: false, name: null }, phone)
    expect(plain.status).toBe(201)
    const room = s.registry.get(String(plain.body.room))
    expect(room?.testing).toBe(false)
    expect(room?.mode).toBe('measured')
  })
})
