/**
 * "Start a party" over real HTTP and real sockets: the waiting TV, the hosting key and its grant, the one
 * request that opens a lobby, and everything that must not open or control one. The clock is the
 * test's own, so two minutes and thirty days pass at once. How the real pages go through it is checked
 * in browsers (scripts/verify-party-start.ts).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { C2S, type Reply, S2C } from '@duncederby/shared/protocol.ts'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createRoom,
  type DisplayClient,
  joinParty,
  joinViewer,
  openClient,
  openDisplay,
  openHost,
  openLobby,
  openPartyHost,
  openStage,
  pagePost,
  sendCut,
  type TrustedPhone,
  unlockPhone,
} from '../../scripts/lib/clients.ts'
import { createGameServer, type GameServer } from './app.ts'
import type { AppEnv } from './app-env.ts'
import { DEFAULTS, type ServerConfig } from './config.ts'
import { MAX_WAITING, MISSES_PER_MINUTE } from './displays.ts'
import { FORBIDDEN_LOG_KEYS } from './event-log.ts'
import { GRANTS_FILE_NAME } from './host-grants.ts'
import { harness, token } from './test-helpers.ts'

const KEY = 'party-start-test-hosting-key'
const ADMIN = 'party-start-test-admin-token'
const ORIGIN = 'https://play.example.com'
const ws = { transports: ['websocket' as const] }

const servers: GameServer[] = []
const sockets: Array<{ socket: { disconnect(): unknown } }> = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of sockets.splice(0)) s.socket.disconnect()
  for (const s of servers.splice(0)) await s.close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const track = <T extends { socket: { disconnect(): unknown } }>(c: T): T => {
  sockets.push(c)
  return c
}
const folder = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'dd-party-'))
  dirs.push(d)
  return d
}

interface Running {
  s: GameServer
  url: string
  tick(ms: number): void
}

/** A server with the test's clock. Play unless told otherwise: what holds there holds without any developer tool. */
async function start(over: Partial<ServerConfig> = {}): Promise<Running> {
  const h = harness()
  const s = await createGameServer(
    { ...DEFAULTS, appEnv: 'play', port: 0, host: '127.0.0.1', logDir: null, organizerToken: KEY, adminToken: ADMIN, publicUrl: ORIGIN, ...over },
    { quiet: true, deps: { now: h.deps.now, schedule: h.deps.schedule } },
  )
  servers.push(s)
  return { s, url: s.url, tick: h.tick }
}

const tvOf = async (r: Running, display?: string): Promise<DisplayClient> => track(await openDisplay(r.url, { ...ws, ...(display ? { display } : {}) }))
const codeOf = (tv: DisplayClient): string => (tv.welcome.state.status === 'waiting' ? tv.welcome.state.code : '')
const statusOf = async (r: Running, code: string, cookie = ''): Promise<{ http: number; status: string; room: string | null }> => {
  const res = await fetch(`${r.url}/api/pair/${code}`, { headers: cookie ? { Cookie: cookie } : {} })
  const b = (await res.json()) as { status?: string; room?: string | null; error?: string }
  return { http: res.status, status: b.status ?? b.error ?? '', room: b.room ?? null }
}
/** Until `ok` holds (messages between sockets take a moment). */
async function soon(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (ok()) return
    await new Promise((res) => setTimeout(res, 10))
  }
  throw new Error(`never happened: ${what}`)
}

/** A request with exactly these headers (fetch adds and hides some). */
function raw(r: Running, method: string, path: string, headers: Record<string, string>, body = ''): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: r.s.port, method, path, headers }, (res) => {
      let out = ''
      res.on('data', (b) => {
        out += b
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: out }))
    })
    req.on('upgrade', (res, socket) => {
      socket.destroy()
      resolve({ status: res.statusCode ?? 0, body: 'upgraded' })
    })
    req.on('error', reject)
    req.end(body)
  })
}

describe('unlocking hosting', () => {
  it('exchanges the key for an opaque cookie that only this host can set or read, and tells no one the key', async () => {
    const r = await start()
    const once = await pagePost(r.url, '/api/host/unlock', { key: KEY, remember: false }, { origin: ORIGIN })
    expect(once.status).toBe(200)
    expect(once.setCookie).toMatch(/^__Host-dd_host=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure$/)
    // Pasted on a phone, with a space too many.
    const kept = await pagePost(r.url, '/api/host/unlock', { key: ` ${KEY} `, remember: true }, { origin: ORIGIN })
    expect(kept.setCookie).toMatch(/^__Host-dd_host=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/)
    const credential = (kept.setCookie ?? '').split(/[=;]/)[1] as string
    for (const said of [JSON.stringify(once.body), JSON.stringify(kept.body)]) {
      expect(said).not.toContain(KEY)
      expect(said).not.toContain(credential)
    }
    expect(credential).not.toBe((once.setCookie ?? '').split(/[=;]/)[1])
  })

  it('refuses a wrong key in the same words for everyone, and after too many makes everyone wait', async () => {
    const r = await start({ authFailuresPerMinute: 3 })
    const tryKey = (key: unknown) => pagePost(r.url, '/api/host/unlock', { key }, { origin: ORIGIN })
    for (const key of ['wrong-key-wrong-key', '', 42]) {
      const x = await tryKey(key)
      expect([x.status, x.body.message, x.setCookie]).toEqual([401, "Couldn't unlock hosting. Check the key and try again.", null])
    }
    // The bucket is empty for every client, the right key and the organizer's form included.
    expect((await tryKey(KEY)).status).toBe(429)
    const form = await fetch(`${r.url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizerToken: KEY }),
    })
    expect(form.status).toBe(429)
    r.tick(61_000)
    expect((await tryKey(KEY)).status).toBe(200)
  })

  it('answers only this exact origin, and only our own pages', async () => {
    const r = await start()
    const body = { key: KEY }
    for (const origin of [
      'https://dev.example.com',
      'http://play.example.com',
      'https://play.example.com:444',
      'https://play.example.com.evil.test',
      'null',
      '',
    ]) {
      const x = await pagePost(r.url, '/api/host/unlock', body, { origin })
      expect([origin, x.status, x.setCookie]).toEqual([origin, 403, null])
    }
    // Without an Origin, without the page's header, or as a form that another page could send.
    const json = { 'Content-Type': 'application/json' }
    expect((await raw(r, 'POST', '/api/host/unlock', { ...json, 'X-Dunce-Derby': '1' }, JSON.stringify(body))).status).toBe(403)
    expect((await raw(r, 'POST', '/api/host/unlock', { ...json, Origin: ORIGIN }, JSON.stringify(body))).status).toBe(403)
    expect(
      (await raw(r, 'POST', '/api/host/unlock', { 'Content-Type': 'text/plain', Origin: ORIGIN, 'X-Dunce-Derby': '1' }, JSON.stringify(body))).status,
    ).toBe(403)
    expect(
      (await raw(r, 'POST', '/api/host/unlock', { ...json, Origin: ORIGIN, 'Sec-Fetch-Site': 'same-site', 'X-Dunce-Derby': '1' }, JSON.stringify(body))).status,
    ).toBe(403)
    // The server offers no other origin a way in, so a browser never sends the page's header across.
    const asked = await raw(r, 'OPTIONS', '/api/host/unlock', { Origin: 'https://evil.test', 'Access-Control-Request-Method': 'POST' })
    expect(asked.status).toBeGreaterThanOrEqual(400)
  })

  it('is off without a key, and on play without an address it can name', async () => {
    const noKey = await start({ organizerToken: null })
    expect((await pagePost(noKey.url, '/api/host/unlock', { key: KEY }, { origin: ORIGIN })).status).toBe(403)
    await expect(openDisplay(noKey.url, ws)).rejects.toMatchObject({ code: 'not-offered' })
    const noUrl = await start({ publicUrl: null })
    expect((await pagePost(noUrl.url, '/api/host/unlock', { key: KEY }, { origin: noUrl.url })).status).toBe(403)
    await expect(openDisplay(noUrl.url, ws)).rejects.toMatchObject({ code: 'not-offered' })
    // A dev server on this machine may do without https; its cookie says so by its name.
    const local = await start({ publicUrl: null, appEnv: 'dev' })
    const x = await pagePost(local.url, '/api/host/unlock', { key: KEY }, { origin: local.url })
    expect(x.setCookie).toMatch(/^dd_host=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict$/)
    expect((await pagePost(local.url, '/api/host/unlock', { key: KEY }, { origin: 'http://127.0.0.1:1' })).status).toBe(403)
  })
})

describe('a hosting grant', () => {
  const trusted = async (r: Running, cookie: string): Promise<boolean> =>
    ((await (await fetch(`${r.url}/api/host`, { headers: { Cookie: cookie } })).json()) as { trusted: boolean }).trusted

  it('is kept as a verifier and an expiry, survives a restart, and ends when it should', async () => {
    const logDir = folder()
    const first = await start({ logDir })
    const kept = await unlockPhone(first.url, KEY, ORIGIN, true)
    const evening = await unlockPhone(first.url, KEY, ORIGIN, false)
    const stored = JSON.parse(readFileSync(join(logDir, GRANTS_FILE_NAME), 'utf8')) as { grants: Array<Record<string, unknown>> }
    expect(stored.grants.map((g) => Object.keys(g).sort())).toEqual([
      ['expiresAt', 'verifier'],
      ['expiresAt', 'verifier'],
    ])
    const text = JSON.stringify(stored)
    for (const secret of [KEY, kept.cookie.split('=')[1] as string, evening.cookie.split('=')[1] as string]) expect(text).not.toContain(secret)
    await servers.splice(0)[0]?.close()

    // The same volume after a redeploy.
    const next = await start({ logDir })
    expect([await trusted(next, kept.cookie), await trusted(next, evening.cookie)]).toEqual([true, true])
    next.tick(12 * 3_600_000 + 1)
    expect([await trusted(next, kept.cookie), await trusted(next, evening.cookie)]).toEqual([true, false])
    next.tick(30 * 24 * 3_600_000)
    expect(await trusted(next, kept.cookie)).toBe(false)
  })

  it('means nothing on the other environment, not with the same key and not with a copy of the file', async () => {
    const logDir = folder()
    const on = (appEnv: AppEnv) => start({ logDir, appEnv })
    const dev = await on('dev')
    const phone = await unlockPhone(dev.url, KEY, ORIGIN, true)
    expect(await trusted(dev, phone.cookie)).toBe(true)
    const play = await on('play')
    expect(await trusted(play, phone.cookie)).toBe(false)
    const tv = await tvOf(play)
    expect((await openLobby(play.url, codeOf(tv), phone, 'Mia')).status).toBe(401)
    // A new key ends every grant made with the old one.
    const rotated = await start({ logDir, appEnv: 'dev', organizerToken: 'another-hosting-key-for-tests' })
    expect(await trusted(rotated, phone.cookie)).toBe(false)
  })

  it('opens and controls its own parties and nothing else', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const other = await unlockPhone(r.url, KEY, ORIGIN)
    const tv = await tvOf(r)
    const opened = await openLobby(r.url, codeOf(tv), phone, 'Mia')
    const room = String(opened.body.room)
    // Not the admin, not a Stream organizer.
    for (const path of ['/stats', '/api/stats', '/api/log'])
      expect((await fetch(`${r.url}${path}`, { headers: { Cookie: phone.cookie } })).status).not.toBe(200)
    const stream = await fetch(`${r.url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: phone.cookie },
      body: JSON.stringify({}),
    })
    expect(stream.status).toBe(401)
    // Not a Stream room's controls, and no party of another phone.
    const streamRoom = await createRoom(r.url, KEY, 'measured')
    await expect(openPartyHost(r.url, streamRoom.room, phone, ws)).rejects.toMatchObject({ code: 'not-host' })
    await expect(openHost(r.url, streamRoom.room, { token: token(1) }, { ...ws, headers: { Cookie: phone.cookie, Origin: ORIGIN } })).rejects.toMatchObject({
      code: 'not-host',
    })
    await expect(openPartyHost(r.url, room, other, ws)).rejects.toMatchObject({ code: 'not-host' })
    // The party cannot be reached by the old controls either: nobody was given a link to it.
    await expect(openHost(r.url, room, { secret: 'A'.repeat(43), token: token(2) }, ws)).rejects.toMatchObject({ code: 'not-host' })
    // Without its token the cookie alone controls nothing.
    await expect(openPartyHost(r.url, room, { ...phone, csrf: other.csrf }, ws)).rejects.toMatchObject({ code: 'not-trusted' })
    await expect(openPartyHost(r.url, room, { ...phone, csrf: '' }, ws)).rejects.toMatchObject({ code: 'not-trusted' })
    track(await openPartyHost(r.url, room, phone, ws))
    // The same phone as a guest of its own party is told that it is the host.
    await expect(joinViewer(r.url, room, token(3), { ...ws, headers: { Cookie: phone.cookie, Origin: ORIGIN } })).rejects.toMatchObject({ code: 'host-phone' })
  })

  it('"Forget this phone" ends it at once, on the open connection too', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN, true)
    const tv = await tvOf(r)
    const room = String((await openLobby(r.url, codeOf(tv), phone, 'Mia')).body.room)
    const host = track(await openPartyHost(r.url, room, phone, ws))
    const kicked: unknown[] = []
    host.socket.on(S2C.kicked, (k: unknown) => kicked.push(k))
    expect((await pagePost(r.url, '/api/host/forget', {}, { ...phone, csrf: 'x'.repeat(43) })).status).toBe(403)
    expect(await trusted(r, phone.cookie)).toBe(true)
    const gone = await pagePost(r.url, '/api/host/forget', {}, phone)
    expect([gone.status, gone.setCookie]).toEqual([200, '__Host-dd_host=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure'])
    await soon(() => kicked.length > 0, 'the host is told')
    expect(kicked).toEqual([{ error: 'not-trusted' }])
    expect(await trusted(r, phone.cookie)).toBe(false)
    await expect(openPartyHost(r.url, room, phone, ws)).rejects.toMatchObject({ code: 'not-trusted' })
    expect((await openLobby(r.url, codeOf(await tvOf(r)), phone, 'Mia')).status).toBe(401)
  })

  it('is asked for again at every message: one that ran out controls nothing on a connection still open', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN, false)
    const room = String((await openLobby(r.url, codeOf(await tvOf(r)), phone, 'Mia')).body.room)
    const host = track(await openPartyHost(r.url, room, phone, ws))
    for (const i of [1, 2]) track(await joinParty(r.url, room, token(i), `Guest ${i}`, ws))
    r.tick(12 * 3_600_000 + 1)
    for (const [event, payload] of [
      [C2S.start, undefined],
      [C2S.reveal, { game: 'g', played: 0 }],
      [C2S.next, { game: 'g', played: 0 }],
      [C2S.playAgain, { game: 'g' }],
      [C2S.submit, { played: 0, submission: { position: 3 } }],
      [C2S.act, { played: 0, action: {} }],
      [C2S.endParty, undefined],
    ] as const)
      expect([event, await host.send(event, payload)]).toEqual([event, { ok: false, error: 'not-trusted' } satisfies Reply])
    expect(r.s.registry.get(room)?.phase).toBe('lobby')
  })
})

describe('a waiting TV', () => {
  it('gets a code for two minutes, then a new one on request; the old one never works again', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const tv = await tvOf(r)
    const old = codeOf(tv)
    expect(old).toMatch(/^\d{6}$/)
    expect(tv.welcome).toMatchObject({ publicUrl: ORIGIN, state: { status: 'waiting', expiresInMs: 120_000 } })
    // Nothing exists yet but a code: no room, and no power over anything.
    expect(r.s.registry.count).toBe(0)
    for (const event of [C2S.start, C2S.endParty, C2S.revoke]) expect((await tv.send(event))?.ok).toBe(false)
    // Asking early changes nothing.
    expect(await tv.send(C2S.newCode)).toMatchObject({ ok: true, state: { status: 'waiting', code: old } })
    r.tick(119_999)
    expect((await statusOf(r, old)).status).toBe('waiting')
    r.tick(2)
    await soon(() => tv.states.length > 0, 'the TV is told')
    expect(tv.states).toEqual([{ status: 'expired' }])
    expect((await openLobby(r.url, old, phone, 'Mia')).body).toMatchObject({ ok: false, error: 'expired', message: 'This code expired.' })

    const again = (await tv.send(C2S.newCode)) as unknown as { ok: true; state: { status: string; code: string } }
    expect(again.state).toMatchObject({ status: 'waiting', expiresInMs: 120_000 })
    expect(again.state.code).not.toBe(old)
    expect((await statusOf(r, old)).status).toBe('expired')
    expect((await openLobby(r.url, old, phone, 'Mia')).status).toBe(410)
    expect((await openLobby(r.url, again.state.code, phone, 'Mia')).status).toBe(201)
    expect(r.s.registry.count).toBe(1)
  })

  it('is not used up by looking: a preview, a guest or a wrong request', async () => {
    const r = await start()
    const tv = await tvOf(r)
    const code = codeOf(tv)
    for (let i = 0; i < 50; i++) expect((await fetch(`${r.url}/api/pair/${code}`, { headers: { 'User-Agent': 'LinkPreview/1.0' } })).status).toBe(200)
    expect((await fetch(`${r.url}/api/pair/${code}/open`)).status).toBe(404)
    // A guest without a grant, and a stranger who made one up.
    expect((await pagePost(r.url, `/api/pair/${code}/open`, { playing: false }, { origin: ORIGIN })).status).toBe(401)
    const fake: TrustedPhone = { cookie: `__Host-dd_host=${'A'.repeat(43)}`, csrf: 'B'.repeat(43), origin: ORIGIN }
    expect((await openLobby(r.url, code, fake, 'Mia')).status).toBe(401)
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    expect((await pagePost(r.url, `/api/pair/${code}/open`, { playing: false }, { ...phone, csrf: 'x'.repeat(43) })).status).toBe(403)
    expect((await pagePost(r.url, `/api/pair/${code}/open`, { playing: false }, { ...phone, origin: 'https://dev.example.com' })).status).toBe(403)
    for (const bad of [{}, { playing: 'yes' }, { playing: true }, { playing: true, name: '   ' }])
      expect((await pagePost(r.url, `/api/pair/${code}/open`, bad, phone)).status).toBe(400)
    expect([(await statusOf(r, code)).status, r.s.registry.count]).toEqual(['waiting', 0])
    expect((await openLobby(r.url, code, phone, 'Mia')).status).toBe(201)
  })

  it('limits wrong codes for everyone together, but not for a trusted phone', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const right = codeOf(await tvOf(r))
    const wrong = right === '000000' ? '000001' : '000000'
    for (let i = 0; i < MISSES_PER_MINUTE; i++) expect(await statusOf(r, wrong)).toMatchObject({ http: 200, status: 'unknown' })
    expect((await statusOf(r, wrong)).http).toBe(429)
    for (const odd of ['1', 'abcdef', '1234567']) expect((await statusOf(r, odd)).http).toBe(429)
    expect(await statusOf(r, wrong, phone.cookie)).toMatchObject({ http: 200, status: 'unknown' })
    expect((await statusOf(r, right)).status).toBe('waiting')
    expect((await openLobby(r.url, wrong, phone, 'Mia')).status).toBe(404)
  })

  it('has a limit on how many wait at once; screens that went away give up their place', async () => {
    const r = await start()
    const list: DisplayClient[] = []
    for (let i = 0; i < MAX_WAITING; i++) list.push(await tvOf(r))
    expect(new Set(list.map(codeOf)).size).toBe(MAX_WAITING)
    await expect(openDisplay(r.url, ws)).rejects.toMatchObject({ code: 'busy' })
    list[0]?.socket.disconnect()
    await soon(() => r.s.io.sockets.sockets.size === MAX_WAITING - 1, 'the TV is gone')
    await tvOf(r)
  })

  it('reloaded before the set-up: a new code, and nothing can be opened on the page that is gone', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const before = await tvOf(r)
    before.socket.disconnect()
    const after = await tvOf(r)
    expect(codeOf(after)).not.toBe(codeOf(before))
    await soon(() => r.s.io.sockets.sockets.size === 1, 'the old page is gone')
    expect((await statusOf(r, codeOf(before))).status).toBe('offline')
    expect((await openLobby(r.url, codeOf(before), phone, 'Mia')).body).toMatchObject({ error: 'screen-gone' })
    expect(r.s.registry.count).toBe(0)
    expect((await openLobby(r.url, codeOf(after), phone, 'Mia')).status).toBe(201)
  })

  it('a lost connection keeps the code; Cancel ends it', async () => {
    const r = await start()
    const tv = await tvOf(r)
    tv.socket.disconnect()
    const back = await tvOf(r, tv.welcome.display)
    expect(back.welcome.display).toBe(tv.welcome.display)
    expect(codeOf(back)).toBe(codeOf(tv))
    // Another TV cannot take it over by guessing.
    expect(codeOf(await tvOf(r, 'C'.repeat(43)))).not.toBe(codeOf(tv))
    expect(await back.send(C2S.cancelDisplay)).toMatchObject({ ok: true })
    expect((await statusOf(r, codeOf(tv))).status).toBe('expired')
  })
})

describe('opening the lobby', () => {
  it('makes one ordinary room on that TV, with the phone as its controller and the host seated once', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const tv = await tvOf(r)
    const bystander = await tvOf(r)
    const opened = await openLobby(r.url, codeOf(tv), phone, 'Mia')
    expect(opened.status).toBe(201)
    const code = String(opened.body.room)
    // The answer has no link and no secret in it: only which room.
    expect(opened.body).toEqual({ ok: true, room: code, already: false })
    const room = r.s.registry.get(code)
    expect(room).toMatchObject({ mode: 'measured', preset: 'party', format: 'points', hostPlays: true, playlist: ['half-baked', 'half-baked', 'half-baked'] })
    // The TV became its stage on the same connection; the other one still waits.
    await tv.until((s) => s.party !== null, 2000)
    expect(tv.states).toEqual([{ status: 'paired', room: code }])
    expect(tv.last?.party).toMatchObject({ pack: 'Quick Derby', rounds: 3, seated: 1, min: 3, max: 8, missing: 2, host: 'Mia' })
    expect(tv.last?.party?.seats[0]).toEqual({ label: 'Mia', host: true })
    expect(bystander.states).toEqual([])
    // A reloaded TV is the room's stage by its address, without any credential.
    const reloaded = track(await openStage(r.url, code, ws))
    expect((await reloaded.until((s) => s.party !== null, 2000)).party).toEqual(tv.last?.party)
    expect((await statusOf(r, codeOf(tv))).status).toBe('connected')
  })

  it('asked again after a lost answer gives the same room, whatever it is asked with', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const code = codeOf(await tvOf(r))
    const all = await Promise.all([1, 2, 3].map(() => openLobby(r.url, code, phone, 'Mia')))
    expect(new Set(all.map((x) => x.body.room)).size).toBe(1)
    expect(all.map((x) => x.status).sort()).toEqual([200, 200, 201])
    const later = await openLobby(r.url, code, phone, null)
    expect(later.body).toMatchObject({ ok: true, room: all[0]?.body.room, already: true })
    const room = r.s.registry.get(String(later.body.room))
    expect([r.s.registry.count, room?.hostPlays, room?.size]).toEqual([1, true, 1])
    // And the page that looks the code up is sent to the party, for this phone alone.
    expect((await statusOf(r, code, phone.cookie)).room).toBe(later.body.room)
    expect((await statusOf(r, code)).room).toBeNull()
  })

  it('two phones that may host, one TV: one opens it, the other is told', async () => {
    const r = await start()
    const a = await unlockPhone(r.url, KEY, ORIGIN)
    const b = await unlockPhone(r.url, KEY, ORIGIN)
    const code = codeOf(await tvOf(r))
    const [x, y] = await Promise.all([openLobby(r.url, code, a, 'Mia'), openLobby(r.url, code, b, 'Bo')])
    expect([x.status, y.status].sort()).toEqual([201, 409])
    const lost = x.status === 409 ? x : y
    expect(lost.body).toMatchObject({ error: 'already-connected', message: 'This TV is already connected. Scan the join code to play.' })
    expect(r.s.registry.count).toBe(1)
  })

  it('a full server does not use the code up', async () => {
    const r = await start({ maxRooms: 1 })
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const first = await tvOf(r)
    const second = await tvOf(r)
    const opened = await openLobby(r.url, codeOf(first), phone, 'Mia')
    expect((await openLobby(r.url, codeOf(second), phone, 'Mia')).status).toBe(503)
    expect((await statusOf(r, codeOf(second))).status).toBe('waiting')
    const host = track(await openPartyHost(r.url, String(opened.body.room), phone, ws))
    expect(await host.send(C2S.endParty)).toEqual({ ok: true })
    await soon(() => r.s.registry.count === 0, 'the party is over')
    expect((await openLobby(r.url, codeOf(second), phone, 'Mia')).status).toBe(201)
  })

  it('a party comes back to a TV that lost its connection at the wrong moment', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const tv = await tvOf(r)
    const opened = await openLobby(r.url, codeOf(tv), phone, 'Mia')
    tv.socket.disconnect()
    // The message may never have arrived: the page says hello with what it knows.
    const back = await tvOf(r, tv.welcome.display)
    expect(back.welcome.state).toEqual({ status: 'paired', room: opened.body.room })
    expect((await back.until((s) => s.party !== null, 2000)).room).toBe(opened.body.room)
  })
})

describe('sockets and where they come from', () => {
  const POLL = '/socket.io/?EIO=4&transport=polling'
  const upgrade = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' }
  const WS = '/socket.io/?EIO=4&transport=websocket'

  it('take no long-polling request and no upgrade from another origin', async () => {
    const r = await start()
    const foreign = ['https://evil.test', 'https://dev.example.com', 'null']
    for (const Origin of foreign) {
      expect([Origin, (await raw(r, 'GET', POLL, { Origin })).status]).toEqual([Origin, 400])
      expect([Origin, (await raw(r, 'GET', WS, { ...upgrade, Origin })).status]).toEqual([Origin, 400])
    }
    expect((await raw(r, 'GET', POLL, { 'Sec-Fetch-Site': 'same-site' })).status).toBe(400)
    // Each later request of an open connection is asked too.
    const open = await raw(r, 'GET', POLL, { Origin: ORIGIN })
    expect(open.status).toBe(200)
    const sid = (JSON.parse(open.body.slice(1)) as { sid: string }).sid
    expect((await raw(r, 'POST', `${POLL}&sid=${sid}`, { Origin: 'https://evil.test', 'Content-Type': 'text/plain' }, '40')).status).toBe(400)
    expect((await raw(r, 'GET', `${WS}&sid=${sid}`, { ...upgrade, Origin: 'https://evil.test' })).status).toBe(400)
    expect((await raw(r, 'POST', `${POLL}&sid=${sid}`, { Origin: ORIGIN, 'Content-Type': 'text/plain' }, '40')).status).toBe(200)
    expect((await raw(r, 'GET', WS, { ...upgrade, Origin: ORIGIN })).status).toBe(101)
  })

  it('need the exact origin as soon as a hosting cookie comes along', async () => {
    const r = await start()
    const { cookie } = await unlockPhone(r.url, KEY, ORIGIN)
    const own = `http://127.0.0.1:${r.s.port}`
    // The server's own port is the same origin as far as a browser is concerned, but not the public address.
    expect((await raw(r, 'GET', POLL, { Origin: own })).status).toBe(200)
    expect((await raw(r, 'GET', POLL, { Origin: own, Cookie: cookie })).status).toBe(400)
    expect((await raw(r, 'GET', WS, { ...upgrade, Cookie: cookie })).status).toBe(400)
    expect((await raw(r, 'GET', WS, { ...upgrade, Cookie: cookie, Origin: ORIGIN })).status).toBe(101)
    // A browser names no origin on its own GET; the token in the hello is what counts then.
    expect((await raw(r, 'GET', POLL, { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200)
  })

  it('the host works over long polling alone', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const room = String((await openLobby(r.url, codeOf(await tvOf(r)), phone, 'Mia')).body.room)
    const host = track(await openPartyHost(r.url, room, phone, { transports: ['polling'] }))
    expect((await host.until((s) => s.party !== null, 2000)).party?.hosting).toMatchObject({ seated: 1, missing: 2, testBots: null })
  })
})

describe('a party on play, from the first scan to the second match', () => {
  it('three rounds to the cap, "Play again" from zero, and the end for everyone', async () => {
    // Two matches pass in a second here: more messages than a person sends in one.
    const r = await start({ messageBurst: 200 })
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const tv = await tvOf(r)
    const room = String((await openLobby(r.url, codeOf(tv), phone, 'Mia')).body.room)
    const host = track(await openPartyHost(r.url, room, phone, ws))
    const anna = track(await joinParty(r.url, room, token(1), 'Anna', ws))
    // A guest is asked for a name by the seats in the snapshot, not by the hello.
    const looking = track(await openClient(r.url, token(77), ws))
    expect(await looking.send(C2S.hello, { role: 'viewer', token: token(77), room })).not.toHaveProperty('needsName')
    looking.socket.disconnect()
    // Two are not enough, whatever is sent.
    expect(await host.send(C2S.start)).toEqual({ ok: false, error: 'too-few-players' })
    const bo = track(await joinParty(r.url, room, token(2), 'Bo', ws))
    for (const c of [anna, tv]) expect(await c.send(C2S.start)).toEqual({ ok: false, error: 'not-host' })
    expect(await host.send(C2S.addBots, { count: 5 })).toEqual({ ok: false, error: 'not-offered' })
    const starts = await Promise.all([host.send(C2S.start), host.send(C2S.start)])
    expect(starts.map((x) => x?.ok).sort()).toEqual([false, true])

    /** Mia cuts best, then Anna, then Bo, in every round. */
    const play = async (): Promise<void> => {
      for (const number of [1, 2, 3]) {
        const open = await host.until((s) => s.phase === 'round-open' && s.game?.round?.number === number, 3000)
        const round = open.game?.round
        if (!round) throw new Error('no round')
        expect(round).toMatchObject({ youPlay: true })
        const { bestCut, generateCake } = await import('../../games/half-baked/cake.ts')
        const cake = generateCake(round.seed)
        const best = bestCut(cake).cut
        const at = (off: number): number => (best + off <= cake.width ? best + off : best - off)
        await host.send(C2S.submit, { played: round.played, submission: { position: best } })
        await sendCut(anna, round.played, at(5))
        await sendCut(bo, round.played, at(14))
        await host.until((s) => s.phase === 'round-closed', 3000)
        const ref = { game: open.game?.id, played: round.played }
        r.tick(1000)
        // A double tap, and the same command once more afterwards: one reveal.
        const taps = await Promise.all([host.send(C2S.reveal, ref), host.send(C2S.reveal, ref)])
        expect(taps.every((x) => x?.ok)).toBe(true)
        const shown = await host.until((s) => s.phase === 'revealed', 3000)
        expect(shown.game?.points?.reveal).toMatchObject({ number, last: number === 3 })
        expect(await anna.send(C2S.next, ref)).toEqual({ ok: false, error: 'not-host' })
        r.tick(1000)
        expect(await host.send(C2S.next, ref)).toMatchObject({ ok: true })
        expect(await host.send(C2S.reveal, ref)).toMatchObject({ ok: true, already: true })
      }
      await host.until((s) => s.phase === 'finished', 3000)
    }
    await play()
    const end = await tv.until((s) => s.phase === 'finished', 3000)
    expect(end.game?.points?.standings).toEqual([
      { label: 'Mia', total: '6', place: 1 },
      { label: 'Anna', total: '3', place: 2 },
      { label: 'Bo', total: '0', place: 3 },
    ])
    expect(end.game?.points?.end).toMatchObject({ winners: ['Mia'], cap: 'Bo' })

    const first = end.game?.id as string
    const again = await Promise.all([host.send(C2S.playAgain, { game: first }), host.send(C2S.playAgain, { game: first })])
    expect(again.every((x) => x?.ok)).toBe(true)
    const fresh = await tv.until((s) => s.phase === 'round-open' && s.game?.id !== first, 3000)
    expect(fresh.game?.round?.number).toBe(1)
    expect(fresh.game?.points?.standings.map((s) => s.total)).toEqual(['0', '0', '0'])
    // A command from the first match does nothing to the second.
    expect(await host.send(C2S.next, { game: first, played: 2 })).toMatchObject({ ok: false })
    expect((await host.send(C2S.playAgain, { game: first })) as { already?: boolean }).toMatchObject({ ok: true, already: true })
    expect(r.s.registry.get(room)?.phase).toBe('round-open')

    const told: unknown[] = []
    for (const c of [host, anna, bo, tv]) c.socket.on(S2C.kicked, (k: unknown) => told.push(k))
    for (const c of [anna, tv]) expect(await c.send(C2S.endParty)).toEqual({ ok: false, error: 'not-host' })
    expect(await host.send(C2S.endParty)).toEqual({ ok: true })
    await soon(() => told.length === 4, 'everyone is told')
    expect(told).toEqual(Array(4).fill({ error: 'ended' }))
    expect(r.s.registry.get(room)).toBeUndefined()
    await expect(joinViewer(r.url, room, token(9), ws)).rejects.toMatchObject({ code: 'no-room' })

    // The statistics have both matches as real ones, and the log has nobody in it.
    const stats = (await (await fetch(`${r.url}/api/stats`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json()) as {
      games: Array<{ room: string; bots: number }>
    }
    expect(stats.games.map((g) => [g.room, g.bots])).toEqual([
      [room, 0],
      [room, 0],
    ])
    const log = JSON.stringify(r.s.memory.events)
    for (const secret of [KEY, 'Mia', 'Anna', '"Bo', phone.csrf, phone.cookie.split('=')[1] as string, codeOf(tv), '127.0.0.1', token(1)])
      expect(log).not.toContain(secret)
    for (const e of r.s.memory.events) for (const k of FORBIDDEN_LOG_KEYS) expect(Object.keys(e)).not.toContain(k)
  })

  it('"Join a party" knows a party by its code, and only that', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const room = String((await openLobby(r.url, codeOf(await tvOf(r)), phone, null)).body.room)
    const look = async (code: string) => {
      const res = await fetch(`${r.url}/api/party/${code}`)
      return { status: res.status, body: (await res.json()) as Record<string, unknown> }
    }
    expect(await look(room.toLowerCase())).toEqual({ status: 200, body: { ok: true, room } })
    const wrong = room === 'BBBB' ? 'CCCC' : 'BBBB'
    for (const code of [wrong, 'AEIO', '-', 'toolong'])
      expect(await look(code)).toMatchObject({ status: 404, body: { message: "We couldn't find that party. Check the code." } })
  })

  it('one host page at a time, the newest; another connection of the same phone is told', async () => {
    const r = await start()
    const phone = await unlockPhone(r.url, KEY, ORIGIN)
    const room = String((await openLobby(r.url, codeOf(await tvOf(r)), phone, 'Mia')).body.room)
    const a = track(await openPartyHost(r.url, room, phone, ws))
    const kicked: unknown[] = []
    a.socket.on(S2C.kicked, (k: unknown) => kicked.push(k))
    const b = track(await openPartyHost(r.url, room, phone, ws))
    await soon(() => kicked.length === 1, 'the older page is told')
    expect(kicked).toEqual([{ error: 'replaced' }])
    expect((await b.until((s) => s.party !== null, 2000)).party?.hosting?.seated).toBe(1)
    // The host is still the host: one seat, connected.
    expect(r.s.registry.get(room)?.host.connected).toBe(true)
    const c = track(await openClient(r.url, '', ws))
    expect(await c.send(C2S.hello, { role: 'host', room, csrf: phone.csrf })).toEqual({ ok: false, error: 'not-trusted' })
  })
})
