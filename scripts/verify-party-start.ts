/**
 * "Start a party" and the environment guard in real browsers, against the production build:
 *
 *   npm run build && npm run verify:party-start ['only=guard,first,codes,race,reload,trust,seats,order,match,host,qr,pixel']
 *
 * The same build runs as play and as dev, each behind https and a public name of its own
 * (lib/party-world.ts), and for the guard under a name that says the opposite. Every TV and phone is a
 * browser with its own profile, driven by touches, clicks and typing; QR codes are read from
 * screenshots by a reader of its own (lib/qr-read.ts) and their addresses opened in another browser.
 * Everything the pages show along the way is kept: at the end no Party screen may have used a word of the
 * Stream or the developer vocabulary, and no page may hold a secret anywhere a script, an address or a
 * stored value could carry it. Synthetic names only; every browser and server is this script's own.
 */
import fs from 'node:fs'
import { bestCut, generateCake } from '../games/half-baked/cake.ts'
import { createRoom, joinParty, sendCut, type ViewerClient } from './lib/clients.ts'
import {
  ADMIN_KEY,
  closeBrowsers,
  codeOn,
  phoneCut,
  HOSTING_KEY,
  hostAction,
  joinAs,
  openPages,
  live,
  openTheLobby,
  openWorld,
  type Page,
  phonePage,
  press,
  pressAt,
  qrOn,
  readable,
  sleep,
  startOnTv,
  text,
  tvPage,
  type,
  unlock,
  visible,
  waitLive,
  waitVisible,
  type World,
} from './lib/party-world.ts'

const only =
  process.argv
    .slice(2)
    .find((a) => a.startsWith('only='))
    ?.slice(5)
    .split(',') ?? null
const OUT = '.verify/party-start'
fs.mkdirSync(OUT, { recursive: true })

let failed = 0
let total = 0
function check(ok: boolean, name: string, detail: unknown = ''): void {
  total++
  if (!ok) failed++
  const why = typeof detail === 'string' ? detail : JSON.stringify(detail)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !why ? '' : ` (${why.slice(0, 400)})`}`)
}

/* ---------- What the pages said and kept, for the two checks over all of them ---------- */

const said: Array<{ where: string; words: string }> = []
/** Keeps what a Party screen says right now. */
async function note(where: string, ...pages: Page[]): Promise<void> {
  for (const p of pages) said.push({ where, words: await readable(p) })
}
const secrets = new Set<string>([HOSTING_KEY, ADMIN_KEY])
const leaks: string[] = []
/** Looks for every secret in what a page, its address, its storage and its requests hold. */
async function search(where: string, ...pages: Page[]): Promise<void> {
  for (const p of pages) {
    const cookies = (await p.send<{ cookies: Array<{ name: string; value: string }> }>('Network.getAllCookies')).cookies
    for (const c of cookies) if (/dd_host|dd_admin/.test(c.name) && c.value) secrets.add(c.value)
    const held = JSON.parse(
      await p.evaluate(`JSON.stringify({
        markup: document.documentElement.outerHTML, address: location.href, referrer: document.referrer, cookie: document.cookie,
        local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), history: JSON.stringify(history.state),
        fields: [...document.querySelectorAll('input')].map((i) => i.value).join('|'),
      })`),
    ) as Record<string, string>
    held.requests = p.requests.join('\n')
    for (const [place, v] of Object.entries(held)) for (const s of secrets) if (v.includes(s)) leaks.push(`${where}: ${place}`)
    if (held.cookie) leaks.push(`${where}: a cookie a script can read`)
  }
}
const troubles: string[] = []
/** Console errors and requests to anywhere else, of every page before it is closed. */
function tidy(w: World, name: string, p: Page, expected: RegExp | null = null): void {
  for (const e of p.errors) if (!expected?.test(e)) troubles.push(`${name}: ${e.slice(0, 160)}`)
  for (const u of p.requests)
    if (!u.startsWith(`${w.base}/`) && !u.startsWith('data:') && !u.startsWith('about:')) troubles.push(`${name} asked ${u.slice(0, 80)}`)
}
/** A refused request is logged by the browser as an error: expected where a refusal is what is tested. */
const REFUSED = /status of 4\d\d|loadingFailed: net::ERR_(ABORTED|FAILED)/

const sockets: ViewerClient[] = []
const guest = async (w: World, room: string, name: string): Promise<ViewerClient> => {
  const v = await joinParty(w.server.url, room, (sockets.length + 1).toString(16).padStart(32, 'e'), name, { transports: ['websocket'] })
  sockets.push(v)
  return v
}
/** Press first, check at once whether the button said no. */
const errorOf = async (p: Page, sel: string): Promise<string> => {
  await waitVisible(p, sel)
  return text(p, sel)
}

async function part(name: string, run: () => Promise<void>): Promise<void> {
  if (only && !only.includes(name)) return
  console.log(`-- ${name}`)
  try {
    await run()
  } catch (e) {
    const open = await Promise.all(openPages().map(async (p) => `${await p.evaluate('location.pathname')} "${(await live(p)).slice(0, 80)}"`)).catch(() => [])
    check(false, `${name}: went through`, `${(e as Error).message.slice(0, 160)} | ${open.join(' | ')}`)
  } finally {
    for (const s of sockets.splice(0)) s.socket.disconnect()
    await closeBrowsers()
  }
}

/* ---------- B. The guard: one build, two environments, names that say the opposite ---------- */

await part('guard', async () => {
  const play = await openWorld({ appEnv: 'play', name: 'dev.example.com', allowTestClock: true })
  const dev = await openWorld({ appEnv: 'dev', name: 'play.example.com' })
  try {
    const p = await tvPage(1280, 900)
    await p.goto(`${play.base}/`)
    check(
      !(await visible(p, 'html[data-env]')) && !/Developer|Try a game|Raw room/.test(await readable(p)),
      'play under a dev name: the home page has no marker and no developer tools',
    )
    await note('home', p)
    for (const path of ['/try', '/specimen', '/try.html', '/host.html', '/specimen.html', '/try?env=dev', '/api/admin/games']) {
      await p.goto(`${play.base}${path}`)
      const status = await p.evaluate<number>(`fetch(${JSON.stringify(path)}).then((r) => r.status)`)
      check(status === 404, `play: ${path} is not there`, status)
    }
    await p.goto(`${play.base}/host`)
    const setup = await readable(p)
    check(/Stream/.test(setup) && !/Rehearsal|Measured|Playlist|Party|Add a game/.test(setup), 'play: /host is the Stream setup alone')
    await type(p, '#organizer-token', HOSTING_KEY)
    await press(p, '#create-button')
    await waitVisible(p, '#created')
    const created = await readable(p)
    check(
      /Copy stage URL for OBS/.test(created) && !/Rehearsal|Measured/.test(created),
      'play: a Stream room is created with its three links, and no room type is named',
    )
    const control = await p.evaluate('document.getElementById("open-control").href')
    await p.goto(control)
    await p.waitFor('document.getElementById("status").textContent.startsWith("Lobby")')
    check(
      !/Rehearsal|Measured|test bot/i.test(await p.evaluate('document.documentElement.outerHTML')),
      'play: the Stream controls know no room type and no test bots',
    )
    const refused = await p.evaluate<string>(`(async () => {
      const post = (b) => fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organizerToken: ${JSON.stringify(HOSTING_KEY)}, ...b }) }).then((r) => r.status)
      return JSON.stringify([await post({ mode: 'rehearsal' }), await post({ playlist: ['half-baked'] }), await post({ game: 'half-baked' }), await post({ preset: 'party' })])
    })()`)
    check(refused === '[403,403,403,403]', 'play: rehearsal, playlist, game and the raw Party are refused', refused)
    await p.goto(`${play.base}/stats`)
    await type(p, '#admin-token', ADMIN_KEY)
    await press(p, 'button[type=submit]')
    await p.waitFor('/events in the log/.test(document.body.innerText)')
    const stats = await readable(p)
    check(!/rehearsal|measured|test bot/i.test(stats), 'play: /stats works behind the admin token and names no room type', stats.slice(0, 200))
    check(
      (await p.send<{ cookies: Array<{ name: string; secure: boolean; httpOnly: boolean; sameSite: string }> }>('Network.getCookies')).cookies.every(
        (c) => c.name.startsWith('__Host-') && c.secure && c.httpOnly && c.sameSite === 'Strict',
      ),
      'its cookie belongs to this host alone',
    )
    tidy(play, 'play', p, REFUSED)

    const d = await tvPage(1280, 900)
    await d.goto(`${dev.base}/try`)
    check(await visible(d, '#admin-token'), 'dev under a play name: /try asks for the admin token')
    await type(d, '#admin-token', ADMIN_KEY)
    await press(d, 'button[type=submit]')
    await d.waitFor('document.querySelectorAll(".try__game").length >= 3')
    check(true, 'dev: and then lists every game')
    await d.goto(`${dev.base}/specimen`)
    check(/Sprites/.test(await readable(d)) && (await visible(d, 'canvas')), 'dev: the specimen page, signed in')
    await d.goto(`${dev.base}/host`)
    const raw = await readable(d)
    check(/Rehearsal/.test(raw) && /Measured/.test(raw) && /Party/.test(raw) && /Playlist/.test(raw), 'dev: /host has the raw room setup')
    await type(d, '#organizer-token', HOSTING_KEY)
    await d.evaluate('document.querySelector("input[name=preset][value=party]").click()')
    await press(d, '#create-button')
    await waitVisible(d, '#created')
    await d.goto(await d.evaluate('document.getElementById("open-control").href'))
    await waitVisible(d, '#bots')
    await press(d, '#bots-button')
    await d.waitFor('/3 test bots/.test(document.getElementById("counts").textContent)')
    check(true, 'dev: the old Party path still works, test bots included')
  } finally {
    await closeBrowsers()
    await play.stop()
    await dev.stop()
  }
})

/* ---------- C. The party ---------- */

const play = await openWorld({ appEnv: 'play', name: 'play.example.com' })
const dev = await openWorld({ appEnv: 'dev', name: 'dev.example.com' })
try {
  await part('first', async () => {
    const tv = await tvPage()
    const mia = await phonePage()
    const code = await startOnTv(play, tv)
    check(/^\d{6}$/.test(code), 'one press on the TV shows a six-digit code')
    check(play.server.registry.count === 0, 'and makes no room')
    await note('waiting TV', tv)
    const words = await live(tv)
    check(
      words ===
        `Host, scan first. Scan with your phone to set up this screen. Or open play.example.com/pair and enter ${code.slice(0, 3)} ${code.slice(3)}. Everyone else, wait for the join code.`,
      'the TV says what the brief says',
      words,
    )
    await mia.goto(`${play.base}/pair/${code}`)
    await waitVisible(mia, '#guest-step')
    check(
      (await readable(mia)).includes('This code is for the host. Scan again when the join code appears.'),
      'a phone without a grant is told the code is for the host',
    )
    await note('guest at the host code', mia)
    await press(mia, '#i-am-host')
    await note('unlock', mia)
    check(
      /Unlock hosting/.test(await readable(mia)) && !(await mia.evaluate<boolean>('document.getElementById("remember").checked')),
      'remembering the phone is off until asked for',
    )
    await type(mia, '#key', 'wrong-hosting-key-wrong')
    await press(mia, '#unlock')
    check((await errorOf(mia, '#key-error')) === "Couldn't unlock hosting. Check the key and try again.", 'a wrong key: the agreed words')
    await type(mia, '#key', HOSTING_KEY)
    await press(mia, '#remember')
    await press(mia, '#unlock')
    await waitVisible(mia, '#setup-step')
    check((await mia.evaluate('document.getElementById("key").value')) === '', 'the key is not kept in its field')
    await note('set-up', mia)
    const setUp = await readable(mia)
    check(
      [
        'Set up your party',
        `Check that your TV shows ${code.slice(0, 3)} ${code.slice(3)}.`,
        'Shown to everyone · Up to 12 characters',
        "I'm playing",
        'Quick Derby · 3 rounds',
        'Half Baked × 3',
        'Open lobby',
      ].every((s) => setUp.includes(s)),
      'the set-up says what the brief says',
      setUp,
    )
    await press(mia, '#playing')
    check(
      (await readable(mia)).includes("You'll run the show without taking a seat.") && !(await visible(mia, '#name')),
      'without a seat the name field is gone',
    )
    await press(mia, '#playing')
    const before = tv.requests.length
    const room = await openTheLobby(mia, 'Mia')
    await waitLive(tv, 'Join the party')
    const lobby = await live(tv)
    check(
      lobby.startsWith(`Join the party. Scan to play. Or go to play.example.com and enter ${room}. Quick Derby · 3 rounds. 1 of 8 players: Mia · Host.`) &&
        lobby.includes('Waiting for 2 more players.') &&
        lobby.endsWith('Mia starts the game on their phone.'),
      'the TV changes in place to its lobby',
      lobby,
    )
    check(
      (await tv.evaluate('location.pathname')) === `/stage/${room}` && !tv.requests.slice(before).some((u) => /\.html|\/stage\//.test(u)),
      'without loading a page again',
    )
    const cookie = (
      await mia.send<{ cookies: Array<{ name: string; domain: string; secure: boolean; httpOnly: boolean; sameSite: string; path: string; expires: number }> }>(
        'Network.getCookies',
      )
    ).cookies
    const c = cookie[0]
    check(
      cookie.length === 1 &&
        c?.name === '__Host-dd_host' &&
        c.secure &&
        c.httpOnly &&
        c.sameSite === 'Strict' &&
        c.path === '/' &&
        c.domain === 'play.example.com',
      'the grant is one __Host- cookie of this host that no script can read',
      cookie,
    )
    check(Math.abs((c?.expires ?? 0) - Date.now() / 1000 - 30 * 86_400) < 120, 'for 30 days, as asked')
    await note('host lobby', mia)
    const hostLobby = await readable(mia)
    check(
      ["You're hosting", `Room ${room} · Quick Derby`, '1 of 8 players', 'Mia', 'Waiting for 2 more players'].every((s) => hostLobby.includes(s)) &&
        (await mia.evaluate<boolean>('document.getElementById("host-start").disabled')),
      'the host lobby: who is in, what is missing, and Start waits',
      hostLobby,
    )
    check(!(await visible(mia, '#host-tools')) && !/bot|test/i.test(hostLobby), 'on play there are no test tools')
    await search('first use', tv, mia)

    /* A returning phone: no key, straight to the set-up, its name already there. */
    const tv2 = await tvPage()
    const code2 = await startOnTv(play, tv2)
    await mia.goto(`${play.base}/pair/${code2}`)
    await waitVisible(mia, '#setup-step')
    check((await mia.evaluate('document.getElementById("name").value')) === 'Mia', 'a trusted phone comes back straight to the set-up, with its name')
    await press(mia, '#playing')
    await press(mia, '#open')
    await waitVisible(mia, '#host-lobby')
    await waitLive(tv2, 'The host starts the game on their phone.')
    await waitLive(tv2, '0 of 8 players')
    check(true, 'a host without a seat: the TV says "The host", and nobody is seated')
    await note('lobby without a seated host', tv2, mia)
    await search('returning use', tv2, mia)
    tidy(play, 'TV', tv)
    tidy(play, 'second TV', tv2)
    tidy(play, 'host phone', mia, REFUSED)
  })

  await part('codes', async () => {
    const tv = await tvPage()
    const phone = await phonePage()
    const old = await startOnTv(play, tv)
    const rooms = play.server.registry.count
    // A preview robot and a guest look at the code first.
    for (let i = 0; i < 5; i++) await fetch(`${play.server.url}/pair/${old}`).then((r) => r.text())
    await fetch(`${play.server.url}/api/pair/${old}`)
    await phone.goto(`${play.base}/pair/${old}`)
    await waitVisible(phone, '#guest-step')
    check(play.server.registry.count === rooms && (await live(tv)).startsWith('Host, scan first'), 'a preview and a guest change nothing on the TV')
    await phone.goto(`${play.base}/pair`)
    await note('TV code', phone)
    const wrong = old === '000000' ? '000001' : '000000'
    await type(phone, '#code', `${wrong.slice(0, 3)} ${wrong.slice(3)}`)
    await press(phone, '#code-step button')
    await phone.waitFor('document.getElementById("code-error").textContent !== ""')
    check((await errorOf(phone, '#code-error')) === 'No screen shows that code. Check the TV.', 'a wrong code is refused in words')
    await type(phone, '#code', `${old.slice(0, 3)} ${old.slice(3)}`)
    await press(phone, '#code-step button')
    await waitVisible(phone, '#unlock-step')
    await type(phone, '#key', HOSTING_KEY)
    await press(phone, '#unlock')
    await waitVisible(phone, '#setup-step')
    check(true, 'the typed code leads to the same set-up')

    play.tick(120_001)
    await waitLive(tv, 'This code expired.')
    await note('expired', tv)
    check(
      (await visible(tv, '#tv-new-code')) && (await tv.evaluate('document.activeElement?.id')) === 'tv-new-code',
      '"Get a new code" is there, and one press away for a remote',
    )
    await type(phone, '#name', 'Mia')
    await press(phone, '#open')
    await waitVisible(phone, '#message-step')
    check((await text(phone, '#message-title')) === 'This code expired.', 'the phone is told that the code expired')
    await note('expired on the phone', phone)
    const loads = tv.requests.filter((u) => u.endsWith('/tv')).length
    await tv.key('Enter')
    await waitLive(tv, 'Host, scan first')
    const fresh = await codeOn(tv)
    check(fresh !== old && tv.requests.filter((u) => u.endsWith('/tv')).length === loads, 'a new code without a reload')
    await phone.goto(`${play.base}/pair/${old}`)
    await waitVisible(phone, '#message-step')
    check((await text(phone, '#message-title')) === 'This code expired.', 'the old one stays dead')
    await press(tv, '#tv-cancel')
    await tv.waitFor('location.pathname === "/"')
    await phone.goto(`${play.base}/pair/${fresh}`)
    await waitVisible(phone, '#message-step')
    check((await text(phone, '#message-title')) === 'This code expired.', 'Cancel goes home and ends the code')
    await search('codes', tv, phone)
    tidy(play, 'TV', tv)
  })

  await part('race', async () => {
    const tv = await tvPage()
    const a = await phonePage()
    const b = await phonePage()
    const code = await startOnTv(play, tv)
    for (const p of [a, b]) {
      await p.goto(`${play.base}/pair/${code}`)
      await unlock(p)
    }
    await type(a, '#name', 'Mia')
    await type(b, '#name', 'Bo')
    const rooms = play.server.registry.count
    await Promise.all([press(a, '#open'), press(b, '#open')])
    const done = '(document.getElementById("host-lobby")?.checkVisibility() || document.getElementById("message-step")?.checkVisibility())'
    await Promise.all([a.waitFor(done, 15_000), b.waitFor(done, 15_000)])
    const states = [await visible(a, '#host-lobby'), await visible(b, '#host-lobby')]
    const loser = states[0] ? b : a
    check(states.filter(Boolean).length === 1 && play.server.registry.count === rooms + 1, 'two trusted phones press at once: one lobby, one room', states)
    check((await text(loser, '#message-text')) === 'This TV is already connected. Scan the join code to play.', 'the other is told to scan the join code')
    await note('already connected', loser)

    /* The answer to "Open lobby" gets lost: the page asks again and gets the same room. */
    const tv2 = await tvPage()
    const c = await phonePage()
    const code2 = await startOnTv(play, tv2)
    await c.goto(`${play.base}/pair/${code2}`)
    await unlock(c)
    await type(c, '#name', 'Cid')
    let dropped = 0
    c.on('Fetch.requestPaused', (e: never) => {
      const { requestId } = e as { requestId: string }
      if (dropped++ === 0) void c.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' })
      else void c.send('Fetch.continueRequest', { requestId })
    })
    await c.send('Fetch.enable', { patterns: [{ urlPattern: '*/open', requestStage: 'Response' }] })
    const count = play.server.registry.count
    const room = await openTheLobby(c, 'Cid')
    await waitLive(tv2, `enter ${room}`)
    check(dropped >= 2 && play.server.registry.count === count + 1, 'a lost answer is asked for again, and there is still one room', { dropped })
    check((await live(tv2)).includes('1 of 8 players: Cid · Host'), 'with the host seated once')
    await search('race', a, b, c)
  })

  await part('reload', async () => {
    const tv = await tvPage()
    const mia = await phonePage()
    const before = await startOnTv(play, tv)
    await tv.goto(`${play.base}/tv`)
    await waitLive(tv, 'Host, scan first', 15_000)
    const after = await codeOn(tv)
    check(after !== before, 'a TV reloaded before the set-up shows a new code')
    await mia.goto(`${play.base}/pair/${before}`)
    await unlock(mia)
    await type(mia, '#name', 'Mia')
    const rooms = play.server.registry.count
    await press(mia, '#open')
    await waitVisible(mia, '#setup-error')
    check(/not connected right now/.test(await text(mia, '#setup-error')) && play.server.registry.count === rooms, 'nothing opens on the page that is gone')
    await mia.goto(`${play.base}/pair/${after}`)
    const room = await openTheLobby(mia, 'Mia')
    await waitLive(tv, 'Join the party')
    await tv.goto(await tv.evaluate('location.href'))
    await waitLive(tv, `enter ${room}`, 15_000)
    await tv.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
    check((await live(tv)).includes('Mia · Host'), 'a TV reloaded after it comes back to its lobby')
    await mia.goto(`${play.base}/${room}`)
    await waitVisible(mia, '#host-lobby')
    check(true, "the host's phone reloaded is still the host")
    // The phone as it was left on the set-up page: the party is already there.
    await mia.goto(`${play.base}/pair/${after}`)
    await waitVisible(mia, '#host-lobby', 15_000)
    check(true, 'and the old set-up address leads it to the party')
    // The TV loses its connection for a moment, in the lobby.
    for (const s of play.server.io.sockets.sockets.values())
      if (s.handshake.headers['user-agent']?.includes('Windows') && !s.handshake.headers.cookie) s.conn.close()
    await sleep(300)
    await waitLive(tv, `enter ${room}`, 10_000)
    await tv.waitFor('document.getElementById("notice").hidden', 10_000)
    check(true, 'a TV that loses its connection in the lobby comes back by itself')
  })

  await part('trust', async () => {
    const tv = await tvPage()
    const mia = await phonePage()
    const code = await startOnTv(play, tv)
    await mia.goto(`${play.base}/pair/${code}`)
    await unlock(mia, { remember: true })
    const room = await openTheLobby(mia, 'Mia')
    const held = (await mia.send<{ cookies: Array<{ name: string; value: string }> }>('Network.getCookies')).cookies[0]
    secrets.add(held?.value ?? '-')

    /* The same cookie, planted on dev, and the other way round. */
    const thief = await phonePage()
    await thief.goto(`${dev.base}/`)
    const plant = (p: Page, w: World, value: string) =>
      p.send('Network.setCookie', { name: '__Host-dd_host', value, url: `${w.base}/`, secure: true, httpOnly: true, path: '/', sameSite: 'Strict' })
    const trusted = (p: Page): Promise<boolean> => p.evaluate<boolean>('fetch("/api/host").then((r) => r.json()).then((b) => b.trusted)')
    await plant(thief, dev, held?.value ?? '')
    check((await trusted(thief)) === false, "play's grant means nothing on dev, which has the same key here")
    const devTv = await tvPage()
    const devCode = await startOnTv(dev, devTv)
    await thief.goto(`${dev.base}/pair/${devCode}`)
    await waitVisible(thief, '#guest-step')
    check(true, 'and its pages treat that phone as a guest')
    await unlock(thief)
    const devHeld = (await thief.send<{ cookies: Array<{ name: string; value: string }> }>('Network.getCookies')).cookies[0]?.value ?? ''
    const other = await phonePage()
    await other.goto(`${play.base}/`)
    await plant(other, play, devHeld)
    check(devHeld !== held?.value && (await trusted(other)) === false, "dev's grant means nothing on play")
    check((await trusted(mia)) === true, "while play's own phone is trusted")

    /* Forgotten: from the page that sets up a TV, in another tab of the same phone. */
    await mia.goto(`${play.base}/pair`)
    await waitVisible(mia, '#forget')
    await press(mia, '#forget')
    await waitVisible(mia, '#message-step')
    check(
      (await trusted(mia)) === false && (await mia.send<{ cookies: unknown[] }>('Network.getCookies')).cookies.length === 0,
      'a forgotten phone has no cookie and no grant',
    )
    await plant(mia, play, held?.value ?? '')
    check((await trusted(mia)) === false, 'and putting the old cookie back does not help')
    await mia.goto(`${play.base}/${room}`)
    await waitVisible(mia, '#name-form').catch(() => undefined)
    check(
      !(await visible(mia, '#host-lobby')) && (await visible(mia, '#name-form')),
      'its party no longer takes it for the host, but asks for a name like anyone',
      `${await mia.evaluate('location.pathname')}: ${(await readable(mia)).slice(0, 200)}`,
    )

    /* Run out: thirty days later, with the cookie still in the browser. */
    const late = await phonePage()
    const tv2 = await tvPage()
    const code2 = await startOnTv(play, tv2)
    await late.goto(`${play.base}/pair/${code2}`)
    await unlock(late, { remember: true })
    const room2 = await openTheLobby(late, 'Lee')
    play.tick(30 * 86_400_000 + 1000)
    for (const n of ['Anna', 'Bo']) await guest(play, room2, n).catch(() => undefined)
    check((await trusted(late)) === false, 'after 30 days the cookie opens nothing')
    const start = await late.evaluate<boolean>('!document.getElementById("host-start") || document.getElementById("host-start").disabled')
    if (!start) {
      await press(late, '#host-start')
      await sleep(600)
    }
    check(play.server.registry.get(room2)?.phase !== 'round-open', 'and controls nothing, not even on the connection that was open')
    await search('trust', tv, mia, thief, other, late)
  })

  await part('seats', async () => {
    const tv = await tvPage()
    const mia = await phonePage()
    const x = await phonePage()
    const y = await phonePage()
    await mia.goto(`${play.base}/pair/${await startOnTv(play, tv)}`)
    await unlock(mia)
    const room = await openTheLobby(mia, 'Anna')
    for (const n of ['Anna', 'Anna (2)', 'Bo', 'Cid', 'Dan', 'Eva']) await guest(play, room, n)
    await waitLive(tv, '7 of 8 players: Anna · Host, Anna (2), Anna (3), Bo, Cid, Dan, Eva.')
    check(true, 'names: the next free number, places in order, the host first')
    for (const p of [x, y]) {
      await p.goto(`${play.base}/${room.toLowerCase()}`)
      await waitVisible(p, '#name-form')
    }
    await note('join form', x)
    const form = await readable(x)
    check(
      [`Join ${room}`, 'Your name', 'Shown to everyone · Up to 12 characters', 'Join party'].every((s) => form.includes(s)),
      'the join form says what the brief says',
      form,
    )
    await type(x, '#name', 'Fia')
    await type(y, '#name', 'Gus')
    await Promise.all([press(x, '#name-submit'), press(y, '#name-submit')])
    await waitLive(tv, 'All 8 seats taken.')
    await sleep(500)
    const inside = [(await live(x)).startsWith("You're in,"), (await live(y)).startsWith("You're in,")]
    const outside = inside[0] ? y : x
    const winner = inside[0] ? x : y
    check(inside.filter(Boolean).length === 1, 'the last seat goes to one of two', [await live(x), await live(y)])
    check((await live(outside)).startsWith('This party is full.'), 'the other reads "This party is full."', await live(outside))
    check(
      (await live(winner)).includes('Quick Derby · 3 rounds') && (await live(winner)).includes('Anna will start on their phone.'),
      'the one who is in reads the pack and who starts',
      await live(winner),
    )
    await note('in, and full', x, y, tv)
    await sleep(400)
    check((await qrOn(tv, `${OUT}/full.png`)).length === 0, 'a full lobby shows no code to scan')
    await press(mia, '#host-start')
    await waitLive(tv, 'Round 1 of 3')
    check(play.server.registry.get(room)?.stageSnapshot().game?.points?.standings.length === 8, 'eight play, the host among them')

    /* Without a seat for the host: eight guests. */
    const tv2 = await tvPage()
    const boss = await phonePage()
    await boss.goto(`${play.base}/pair/${await startOnTv(play, tv2)}`)
    await unlock(boss)
    const room2 = await openTheLobby(boss, null)
    for (const n of ['Anna', 'Bo']) await guest(play, room2, n)
    await waitLive(tv2, 'Waiting for 1 more player.')
    check(await boss.evaluate<boolean>('document.getElementById("host-start").disabled'), 'two guests and a host without a seat are not enough')
    for (const n of ['Cid', 'Dan', 'Eva', 'Fia', 'Gus', 'Hal']) await guest(play, room2, n)
    await waitLive(tv2, 'All 8 seats taken.')
    await press(boss, '#host-start')
    await waitLive(boss, 'Round 1 of 3')
    await note('a host without a seat, during a round', boss)
    check(
      !(await visible(boss, '#input')) && (await live(boss)).includes('0 of 8 cut'),
      'the host without a seat follows the round, with nothing to cut',
      await live(boss),
    )
    check((await live(boss)).length < 120, 'and sees no list of players')
  })

  await part('order', async () => {
    // Long polling carries the answer to the hello and the first snapshot in one response, in either order
    // as far as the page is concerned. A guest is asked for a name every time.
    const tv = await tvPage()
    const mia = await phonePage()
    await mia.goto(`${play.base}/pair/${await startOnTv(play, tv)}`)
    await unlock(mia)
    const room = await openTheLobby(mia, 'Mia')
    const sam = await phonePage()
    let asked = 0
    const other: string[] = []
    for (let i = 0; i < 25; i++) {
      await sam.goto(`${play.base}/${room}`)
      await waitVisible(sam, '#name-form', 3000).then(
        () => asked++,
        async () => other.push(await live(sam)),
      )
    }
    check(asked === 25, 'a guest who loads the page 25 times is asked for a name 25 times', other)
    await joinAs(sam, 'Sam')
    await waitLive(sam, "You're in, Sam")
    let seated = 0
    for (let i = 0; i < 10; i++) {
      await sam.goto(`${play.base}/${room}`)
      await waitLive(sam, "You're in, Sam", 3000).then(
        () => seated++,
        async () => other.push(await live(sam)),
      )
    }
    check(seated === 10 && play.server.registry.get(room)?.stageSnapshot().party?.seated === 2, 'and one with a seat has the same one back 10 times', other)
  })

  await part('match', async () => {
    const tv = await tvPage()
    const mia = await phonePage()
    const sam = await phonePage()
    const late = await phonePage()
    await mia.goto(`${play.base}/pair/${await startOnTv(play, tv)}`)
    await unlock(mia)
    const room = await openTheLobby(mia, 'Mia')
    await sam.goto(`${play.base}/${room}`)
    await joinAs(sam, 'Sam')
    await waitLive(sam, "You're in, Sam")
    const bo = await guest(play, room, 'Bo')
    await waitLive(tv, '3 of 8 players')
    check(!(await live(tv)).includes('Waiting for'), 'three are enough')
    const at = await startAt(mia)
    // A double tap on Start.
    await pressAt(mia, at.x, at.y)
    await pressAt(mia, at.x, at.y)

    const match = async (n: number): Promise<void> => {
      for (const i of [1, 2, 3]) {
        await waitLive(tv, `Round ${i} of 3`, 15_000)
        await tv.waitFor('/s left/.test(document.getElementById("live").textContent)', 10_000)
        const round = play.server.registry.get(room)?.stageSnapshot().game?.round
        if (!round) throw new Error('no round')
        const cake = generateCake(round.seed)
        const best = bestCut(cake).cut
        const off = (k: number): number => (best + k <= cake.width ? best + k : best - k)
        if (n === 1 && i < 3)
          check(/^(Cut now|Drag to aim)/.test(await live(mia)), `round ${i}: the second tap reached nothing on the cake that came up`, await live(mia))
        if (n === 1 && i === 1) {
          check(!(await visible(mia, '#host-bar')), "the host's phone has the task and no button while the round is open")
          await late.goto(`${play.base}/${room}`)
          await joinAs(late, 'Lou')
          await waitLive(late, 'Game in progress.')
          check((await live(late)) === "Game in progress. You'll play in the next game.", 'a late guest: the agreed words', await live(late))
          await note('late', late)
        }
        await phoneCut(mia, cake, best)
        if (n === 1 && i === 2) {
          // The host's phone falls asleep or reloads in the middle of a round.
          await mia.goto(`${play.base}/${room}`)
          await waitLive(mia, 'Cut locked', 15_000)
          check(true, "the host's phone reloaded in a round has its own cut back")
        }
        await phoneCut(sam, cake, off(5))
        if (n === 2) await phoneCut(late, cake, off(9))
        await sendCut(bo, round.played, off(15))
        await mia.waitFor('document.getElementById("host-action")?.checkVisibility()', 15_000)
        if (n === 1 && i === 1) {
          check((await text(mia, '#host-action')) === 'Show results', 'the round closes: "Show results"')
          await note('host, closed', mia, sam, tv)
          check(!(await visible(sam, '#host-bar')), 'a guest has no such button')
        }
        await hostAction(mia, 'Show results')
        await waitLive(tv, 'losest', 10_000)
        const label = i < 3 ? 'Next round' : 'Show final scores'
        await mia.waitFor(`document.getElementById("host-action").textContent === ${JSON.stringify(label)}`)
        if (n === 1 && i === 1) {
          const phone = await readable(mia)
          check(!/Sam|Bo\b/.test(phone) && phone.includes('+2 points'), "the host's phone shows its own result and nobody else's", phone)
          await note('host, revealed', mia, sam, tv)
          // A finger that presses twice: the button waits a moment before it takes the next step.
          const r = JSON.parse(await mia.evaluate('JSON.stringify(document.getElementById("host-action").getBoundingClientRect())')) as DOMRectLike
          const spot = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          await mia.waitFor('!document.getElementById("host-action").disabled')
          await pressAt(mia, spot.x, spot.y)
          await pressAt(mia, spot.x, spot.y)
          await sleep(500)
          check(play.server.registry.get(room)?.stageSnapshot().game?.round?.number === 2, 'a double tap on "Next round" opens one round')
        } else await hostAction(mia, label)
      }
      await waitLive(tv, 'wears the cap', 10_000)
    }
    await match(1)
    const end = await live(tv)
    check(end === 'Mia wins. Bo wears the cap.', 'three rounds to the cap', end)
    const totals = (): string[] => (play.server.registry.get(room)?.stageSnapshot().game?.points?.standings ?? []).map((s) => `${s.label} ${s.total}`)
    check(JSON.stringify(totals()) === '["Mia 6","Sam 3","Bo 0"]', 'with the totals of three rounds', totals())
    await mia.waitFor('document.getElementById("host-action").textContent === "Play again"')
    check((await visible(mia, '#host-end')) && !/Sam 3|Bo 0/.test(await readable(mia)), '"Play again" and "End party", and no list of results')
    await note('final', mia, sam, late, tv)
    // Two leave between the matches, and one comes back.
    for (const p of [sam, late]) await p.goto('about:blank')
    await sleep(500)
    play.tick(121_000)
    await mia.waitFor('document.getElementById("host-missing").checkVisibility()', 10_000)
    check(
      (await text(mia, '#host-missing')) === 'Waiting for 1 more player' && (await mia.evaluate<boolean>('document.getElementById("host-action").disabled')),
      '"Play again" waits too when players have left, and says for how many',
    )
    await sam.goto(`${play.base}/${room}`)
    await late.goto(`${play.base}/${room}`)
    await mia.waitFor('!document.getElementById("host-missing").checkVisibility() && !document.getElementById("host-action").disabled', 10_000)
    check(true, 'and is ready again when they are back in their seats')
    await hostAction(mia, 'Play again')
    await waitLive(tv, 'Round 1 of 3', 10_000)
    check(JSON.stringify(totals()) === '["Mia 0","Sam 0","Bo 0","Lou 0"]', '"Play again" starts from zero, with the late guest in', totals())
    await match(2)
    check(totals()[0] === 'Mia 9' && totals().length === 4, 'and a second match is played to its end', totals())

    await press(mia, '#host-end')
    await waitVisible(mia, '#host-dialog')
    check((await text(mia, '#host-dialog h2')) === 'End this party for everyone?', '"End party" asks first')
    await note('end party', mia)
    await press(mia, '#host-end-no')
    check(!(await visible(mia, '#host-dialog')) && play.server.registry.get(room) !== undefined, '"Keep playing" changes nothing')
    await press(mia, '#host-end')
    await press(mia, '#host-end-yes')
    for (const p of [mia, sam, late]) await waitLive(p, 'The party is over.')
    await waitVisible(tv, '#actions a')
    check(
      (await text(tv, '#notice')) === 'This party has ended.' && play.server.registry.get(room) === undefined,
      'ended for everyone, and the TV offers the next one',
    )
    await note('over', mia, sam, tv)
    await press(tv, '#actions a')
    await waitLive(tv, 'Host, scan first', 15_000)
    check(true, 'one press away')
    await search('match', tv, mia, sam, late)
    for (const [n, p] of Object.entries({ tv, mia, sam, late })) tidy(play, n, p)
  })

  await part('host', async () => {
    // Dev: testing alone with server-run bots.
    const tv = await tvPage()
    const mia = await phonePage()
    await mia.goto(`${dev.base}/pair/${await startOnTv(dev, tv)}`)
    await unlock(mia)
    const room = await openTheLobby(mia, 'Mia')
    check((await visible(mia, '#host-tools')) && (await text(mia, '#host-tools h2')) === 'Test tools', 'dev: the host lobby has its test tools')
    await press(mia, '#host-bot-all')
    await waitLive(tv, 'All 8 seats taken.')
    // The phone hears of it in the same moment as the TV, give or take a few milliseconds.
    await mia.waitFor('document.querySelector("#host-tools .entry__hint")?.textContent === "Every seat is taken."', 3000).catch(() => undefined)
    check(
      (await text(mia, '#host-tools .entry__hint')) === 'Every seat is taken.' &&
        (await mia.evaluate<boolean>('document.getElementById("host-bot-one").disabled')),
      'bots take the free seats and no more',
    )
    await press(mia, '#host-start')
    await waitLive(tv, 'Round 1 of 3')
    const cake = generateCake(dev.server.registry.get(room)?.stageSnapshot().game?.round?.seed ?? 0)
    await phoneCut(mia, cake, bestCut(cake).cut)
    await hostAction(mia, 'Show results')
    await waitLive(tv, 'losest', 10_000)
    check(true, 'dev: one person and seven bots play a round')
    const made = dev.server.registry.get(room)
    check(made?.mode === 'rehearsal', 'and its results stay out of the statistics')
    // The raw way is still there for testing, next to it.
    const raw = await createRoom(dev.server.url, HOSTING_KEY, 'rehearsal', { preset: 'party', playlist: ['think-alike'], names: true })
    await tv.goto(`${dev.base}/stage/${raw.room}`)
    await waitLive(tv, `Lobby. Join at dev.example.com/${raw.room}`, 10_000)
    check(true, 'dev: a raw Party room keeps its old lobby')
  })

  await part('qr', async () => {
    for (const [w, h, least, most] of [
      [1280, 720, 260, 300],
      [1920, 1080, 390, 450],
    ] as const) {
      const size = `${w} x ${h}`
      const tv = await tvPage(w, h)
      const code = await startOnTv(play, tv)
      await sleep(400)
      const [setup, ...more] = await qrOn(tv, `${OUT}/setup-${h}.png`)
      check(
        setup?.text === `https://play.example.com/pair/${code}` && more.length === 0,
        `${size}: the setup code holds the public address and the digits on the screen`,
        setup?.text ?? 'none',
      )
      const phone = await phonePage()
      await phone.goto(setup?.text ?? '')
      await waitVisible(phone, '#guest-step')
      check(true, `${size}: another browser opens that address and is told it is for the host`)
      await unlock(phone)
      const room = await openTheLobby(phone, 'Mia')
      await waitLive(tv, `enter ${room}`)
      await tv.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
      await sleep(600)
      const [join, ...others] = await qrOn(tv, `${OUT}/join-${h}.png`)
      check(
        join?.text === `https://play.example.com/${room}` && others.length === 0,
        `${size}: the join code holds the public address of the room`,
        join?.text ?? 'none',
      )
      const plate = (join?.size ?? 0) + (join?.module ?? 0) * 8
      check(plate >= least && plate <= most, `${size}: its plate is ${plate} px square, ${join?.module} px a module`, plate)
      check(JSON.stringify([join?.light, join?.dark]) === '[[255,255,255],[0,0,0]]', `${size}: plain black on plain white, four clean modules all round`)
      check(
        setup !== undefined &&
          JSON.stringify(setup.light) !== JSON.stringify(join?.light) &&
          setup.x > w / 2 &&
          (join?.x ?? w) < w / 2 &&
          setup.size < (join?.size ?? 0),
        `${size}: the host's code has another color, place and size`,
      )
      const scanner = await phonePage()
      await scanner.goto(join?.text ?? '')
      await waitVisible(scanner, '#name-form')
      check((await text(scanner, '#name-title')) === `Join ${room}`, `${size}: another browser opens it and is asked for a name`)
      await closeBrowsers()
    }
  })

  await part('pixel', async () => {
    const tv = await tvPage()
    await tv.goto(`${play.base}/tv?look=pixel`)
    await waitLive(tv, 'Host, scan first')
    const code = await codeOn(tv)
    const [setup] = await qrOn(tv, `${OUT}/setup-pixel.png`)
    check(
      (await tv.evaluate('document.getElementById("stage").dataset.look')) === 'pixel' && !tv.requests.some((u) => /\.webp/.test(u)),
      '?look=pixel: the waiting TV without any painted file',
    )
    check(setup?.text === `https://play.example.com/pair/${code}`, 'its setup code reads the same', setup?.text ?? 'none')
    const phone = await phonePage()
    await phone.goto(`${play.base}/pair/${code}`)
    await unlock(phone)
    const room = await openTheLobby(phone, 'Mia')
    await waitLive(tv, `enter ${room}`)
    await sleep(500)
    const [join] = await qrOn(tv, `${OUT}/join-pixel.png`)
    check(
      join?.text === `https://play.example.com/${room}` && (await tv.evaluate('location.search')) === '?look=pixel',
      'and its join code, with the look kept',
      join?.text ?? 'none',
    )
    await note('pixel lobby', tv)
    for (const n of ['Anastasia', 'Bartholomew', 'Christopher', 'Wilhelmina', 'Anastasia', 'Gwendolyn']) await guest(play, room, n)
    await waitLive(tv, '7 of 8 players')
    await sleep(300)
    await tv.screenshot(`${OUT}/lobby-pixel-7.png`)

    // The painted art fails: the same two screens on the pixel stage.
    const broken = await tvPage()
    await broken.send('Network.setBlockedURLs', { urls: ['*studio*.webp'] })
    await broken.goto(`${play.base}/tv`)
    await waitLive(broken, 'Host, scan first', 15_000)
    check(
      (await broken.evaluate('document.getElementById("stage").dataset.look')) === 'pixel' && (await qrOn(broken, `${OUT}/setup-fallback.png`)).length === 1,
      'blocked art: the pixel stage shows the code',
    )
  })

  await part('testgame', async () => {
    // Dev: "Test a game" offers one game for 1, 3 or 10 rounds in place of the pack.
    const tv = await tvPage()
    const phone = await phonePage()
    const code = await startOnTv(dev, tv)
    await phone.goto(`${dev.base}/pair/${code}`)
    await unlock(phone)
    check((await visible(phone, '#test-row')) && !(await visible(phone, '#test-pick')), 'dev: the set-up has "Test a game", off until it is switched on')
    await press(phone, '#test')
    check((await visible(phone, '#test-pick')) && !(await visible(phone, '#pack')), 'dev: switched on, a game and its rounds take the place of the pack')
    const offered = await phone.evaluate<string>('[...document.querySelectorAll("#test-game option")].map((o) => o.value + "=" + o.textContent).join("|")')
    check(offered.includes('hold-my-chalk=Hold My Chalk') && offered.includes('half-baked=Half Baked'), 'dev: every game a party can play is offered', offered)
    await phone.evaluate(`(() => {
      const s = document.getElementById('test-game')
      s.value = 'hold-my-chalk'
      document.querySelector('input[name="test-rounds"][value="1"]').click()
      return ''
    })()`)
    await note('test a game', phone)
    const room = await openTheLobby(phone, 'Mia')
    await waitLive(tv, 'Join the party')
    const lobby = await live(tv)
    check(
      lobby.includes('Hold My Chalk · 1 round.') && dev.server.registry.get(room)?.playlist.join() === 'hold-my-chalk',
      'dev: the TV lobby names the game and one round',
      lobby,
    )
    // Play: no switch, and nothing about it in the page.
    const tv2 = await tvPage()
    const phone2 = await phonePage()
    const code2 = await startOnTv(play, tv2)
    await phone2.goto(`${play.base}/pair/${code2}`)
    await unlock(phone2)
    const page = await phone2.evaluate<string>('document.documentElement.outerHTML')
    check(!/test-row|Test a game|test-game/.test(page), 'play: the set-up has no "Test a game", not even hidden in the page')
  })
} finally {
  await closeBrowsers()
  await play.stop()
  await dev.stop()
}

/* ---------- Over everything the pages showed and kept ---------- */

const FORBIDDEN = /\b(chat|viewers?|OBS|browser source|presets?|advanc\w*|eliminat\w*|surviv\w*|challengers?|rehearsal|measured)\b/i
if (said.length) {
  const found = said.flatMap(({ where, words }) => {
    const m = FORBIDDEN.exec(words)
    return m ? [`${where}: "${words.slice(Math.max(0, m.index - 20), m.index + 25).replace(/\s+/g, ' ')}"`] : []
  })
  check(found.length === 0, `no Party screen uses a Stream or developer word (${said.length} screens read)`, found.join(' | '))
  check(leaks.length === 0, 'no key and no grant in any markup, address, referrer, field, storage or request', [...new Set(leaks)].join(' | '))
  check(troubles.length === 0, 'no console errors, and no request to any other origin', [...new Set(troubles)].join(' | '))
}
console.log(`${total - failed} of ${total} passed`)
// A run that checked nothing (a part misspelled, a comma eaten by the shell) is no success.
if (total === 0) console.error("Nothing was checked: quote the list of parts, for example 'only=first,match'.")
process.exit(failed || total === 0 ? 1 : 0)

/* ---------- Small things ---------- */

interface DOMRectLike {
  left: number
  top: number
  width: number
  height: number
}

async function startAt(phone: Page): Promise<{ x: number; y: number }> {
  await phone.waitFor('document.getElementById("host-start") && !document.getElementById("host-start").disabled')
  const r = JSON.parse(await phone.evaluate('JSON.stringify(document.getElementById("host-start").getBoundingClientRect())')) as DOMRectLike
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
