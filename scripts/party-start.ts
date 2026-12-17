/**
 * "Start a party", captured as a person meets its screens, from the home page to the second match:
 *
 *   npm run build
 *   node --experimental-strip-types --no-warnings scripts/party-start.ts [out=.captures/party-start]
 *
 * The TV at 1920 x 1080 and 1280 x 720, phones at 360 x 640 (two device pixels per CSS pixel), and one contact
 * sheet in order. Synthetic names and an example.com address; the production build on a server of its
 * own (lib/party-world.ts) that ends with the run. The pictures are git- and docker-ignored.
 */
import fs from 'node:fs'
import path from 'node:path'
import { bestCut, generateCake } from '../games/half-baked/cake.ts'
import { joinParty, sendCut, type ViewerClient } from './lib/clients.ts'
import {
  browser,
  closeBrowsers,
  codeOn,
  phoneCut,
  HOSTING_KEY,
  hostAction,
  openTheLobby,
  openWorld,
  type Page,
  phonePage,
  press,
  sleep,
  startOnTv,
  tvPage,
  type,
  waitLive,
  waitVisible,
  type World,
} from './lib/party-world.ts'

const out = path.resolve(
  process.argv
    .slice(2)
    .find((a) => a.startsWith('out='))
    ?.slice(4) ?? '.captures/party-start',
)
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })

interface Shot {
  file: string
  caption: string
  wide: boolean
}
const shots: Shot[] = []
let n = 0

/** One moment: the TV in both sizes, or a phone. */
async function tvShot(id: string, caption: string, tv: Page, small: Page): Promise<void> {
  const no = String(++n).padStart(2, '0')
  await sleep(350)
  await tv.screenshot(path.join(out, `${no}-tv-${id}-1920x1080.png`))
  await small.screenshot(path.join(out, `${no}-tv-${id}-1280x720.png`))
  shots.push({ file: `${no}-tv-${id}-1280x720.png`, caption: `${no} TV: ${caption}`, wide: true })
}
async function phoneShot(id: string, caption: string, phone: Page): Promise<void> {
  const no = String(++n).padStart(2, '0')
  await sleep(350)
  await phone.screenshot(path.join(out, `${no}-phone-${id}-360x640.png`))
  shots.push({ file: `${no}-phone-${id}-360x640.png`, caption: `${no} Phone: ${caption}`, wide: false })
}

const sockets: ViewerClient[] = []
/** Guests without a picture of their own. */
async function guests(w: World, room: string, names: string[]): Promise<void> {
  for (const name of names)
    sockets.push(await joinParty(w.server.url, room, (sockets.length + 1).toString(16).padStart(32, 'd'), name, { transports: ['websocket'] }))
}

const play = await openWorld({ appEnv: 'play', name: 'play.example.com', codes: ['742619', '508331', '316804', '927450'] })
try {
  const tv = await tvPage(1920, 1080)
  const small = await tvPage()
  const mia = await phonePage()
  const sam = await phonePage()

  /* ---- Home, on both ---- */
  await tv.goto(`${play.base}/`)
  await small.goto(`${play.base}/`)
  await tvShot('home', 'the home page on a big screen', tv, small)
  for (const p of [tv, small]) await press(p, '.home__party--screen summary')
  await tvShot('home-hint', '"Playing on a TV?"', tv, small)
  await sam.goto(`${play.base}/`)
  await phoneShot('home', 'the home page', sam)
  await press(sam, '#start-phone summary')
  await phoneShot('home-start', '"Start a party" on a phone', sam)

  /* ---- The waiting TV, and a code that ran out ---- */
  await startOnTv(play, tv)
  await startOnTv(play, small)
  await tvShot('waiting', 'one press: waiting for the host', tv, small)
  play.tick(120_001)
  for (const p of [tv, small]) await waitLive(p, 'This code expired.')
  await tvShot('expired', 'two minutes later', tv, small)
  for (const p of [tv, small]) {
    await press(p, '#tv-new-code')
    await waitLive(p, 'Host, scan first')
  }

  /* ---- The phone: first use ---- */
  const code = await codeOn(tv)
  await mia.goto(`${play.base}/pair`)
  await phoneShot('tv-code', 'the code typed instead of scanned', mia)
  await mia.goto(`${play.base}/pair/${code}`)
  await waitVisible(mia, '#guest-step')
  await phoneShot('for-the-host', 'what any phone sees first', mia)
  await press(mia, '#i-am-host')
  await phoneShot('unlock', 'unlock hosting', mia)
  await type(mia, '#key', 'not-the-right-key')
  await press(mia, '#unlock')
  await waitVisible(mia, '#key-error')
  await phoneShot('unlock-wrong', 'a wrong key', mia)
  await type(mia, '#key', HOSTING_KEY)
  await press(mia, '#remember')
  await press(mia, '#unlock')
  await waitVisible(mia, '#setup-step')
  await type(mia, '#name', 'Mia')
  await phoneShot('set-up', 'set up your party', mia)
  await press(mia, '#playing')
  await phoneShot('set-up-no-seat', 'a host who does not play', mia)
  await press(mia, '#playing')

  /* ---- The lobby ---- */
  const room = await openTheLobby(mia, 'Mia')
  await small.goto(`${play.base}/stage/${room}`)
  const lobby = async (count: string): Promise<void> => {
    for (const p of [tv, small]) {
      await waitLive(p, `${count} of 8 players`, 15_000)
      await p.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
    }
  }
  await lobby('1')
  await tvShot('lobby-1', 'the lobby with one player', tv, small)
  await phoneShot('host-lobby-1', "the host's lobby: two more to go", mia)
  await sam.goto(`${play.base}/join`)
  await type(sam, '#code', room)
  await phoneShot('join-code', 'joining with the room code', sam)
  await press(sam, '#continue')
  await waitVisible(sam, '#name-form')
  await type(sam, '#name', 'Sam')
  await phoneShot('join', 'a guest joins', sam)
  await press(sam, '#name-submit')
  await waitLive(sam, "You're in, Sam")
  await phoneShot('you-are-in', 'and is in', sam)
  await guests(play, room, ['Anastasia'])
  await lobby('3')
  await tvShot('lobby-3', 'three players', tv, small)
  await phoneShot('host-lobby-3', 'the host can start', mia)
  await guests(play, room, ['Bartholomew', 'Anastasia', 'Wilhelmina', 'Bo', 'Christopher'])
  await lobby('8')
  await tvShot('lobby-8', 'eight players: no code any more', tv, small)
  const ninth = await phonePage()
  await ninth.goto(`${play.base}/${room}`)
  await waitLive(ninth, 'is full')
  await phoneShot('full', 'the ninth guest', ninth)
  await ninth.close()

  /* ---- A match: the host's one action at every stage ---- */
  await press(mia, '#host-start')
  const OFFSETS = [
    [1, -4, 6, -9, 13, 3, -20, 8],
    [-2, 0, 5, 7, -11, 16, 4, -14],
    [3, -1, 9, -6, 12, -18, 2, 22],
  ]
  for (const [i, offsets] of OFFSETS.entries()) {
    await waitLive(tv, `Round ${i + 1} of 3`, 15_000)
    await tv.waitFor('/s left/.test(document.getElementById("live").textContent)', 10_000)
    const round = play.server.registry.get(room)?.stageSnapshot().game?.round
    if (!round) throw new Error('no round')
    const cake = generateCake(round.seed)
    const best = bestCut(cake).cut
    const at = (off: number): number => Math.max(0, Math.min(cake.width, best + off))
    if (i === 0) {
      await sleep(1700)
      await phoneShot('host-plays', "the host's phone during a round: the same task as everyone", mia)
    }
    await phoneCut(mia, cake, at(offsets[0] as number))
    if (i === 0) await phoneShot('host-locked', 'the host has cut', mia)
    await phoneCut(sam, cake, at(offsets[1] as number))
    for (const [k, v] of sockets.entries()) await sendCut(v, round.played, at(offsets[k + 2] as number))
    await mia.waitFor('document.getElementById("host-action")?.textContent === "Show results" && !document.getElementById("host-action").disabled', 10_000)
    if (i === 0) {
      await phoneShot('host-show-results', 'the round has closed', mia)
      await tvShot('closed', 'the round has closed', tv, small)
    }
    await hostAction(mia, 'Show results')
    const next = i < 2 ? 'Next round' : 'Show final scores'
    await mia.waitFor(
      `document.getElementById("host-action")?.textContent === ${JSON.stringify(next)} && !document.getElementById("host-action").disabled`,
      10_000,
    )
    await sleep(4200)
    if (i === 0) {
      await tvShot('verdict', 'the verdict, both lines on a dark plate', tv, small)
      await phoneShot('host-next', 'the results are out', mia)
    }
    if (i === 2) await phoneShot('host-final', 'after the last round', mia)
    await hostAction(mia, next)
  }
  await waitLive(tv, 'wears the cap', 10_000)
  await tvShot('final', 'the final screen', tv, small)
  await mia.waitFor('document.getElementById("host-action")?.textContent === "Play again" && !document.getElementById("host-action").disabled', 10_000)
  await phoneShot('host-end', "the end on the host's phone", mia)
  await phoneShot('guest-end', "the end on a guest's phone", sam)
  await press(mia, '#host-end')
  await waitVisible(mia, '#host-dialog')
  await phoneShot('end-party', 'ending it takes two presses', mia)
  await press(mia, '#host-end-yes')
  await waitLive(tv, 'cap').catch(() => undefined)
  await waitVisible(tv, '#actions')
  await tvShot('ended', 'the party is over', tv, small)
  await phoneShot('guest-over', 'and on a phone', sam)

  /* ---- Back with a trusted phone, and a TV already taken ---- */
  const second = await startOnTv(play, tv)
  await mia.goto(`${play.base}/pair/${second}`)
  await waitVisible(mia, '#setup-step')
  await phoneShot('returning', 'the same phone next time: no key', mia)
  await press(mia, '#playing')
  await openTheLobbyWithout(mia)
  await waitLive(tv, 'The host starts the game on their phone.')
  await small.goto(`${play.base}/stage/${await mia.evaluate('location.pathname.slice(1)')}`)
  await waitLive(small, 'The host starts the game on their phone.')
  await small.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
  await tvShot('lobby-no-seat', 'a host who does not play', tv, small)
  await sam.goto(`${play.base}/pair/${second}`)
  await waitVisible(sam, '#message-step')
  await phoneShot('already-connected', 'a second phone at the same TV', sam)

  /* ---- The pixel stage, the fallback ---- */
  await tv.goto(`${play.base}/tv?look=pixel`)
  await small.goto(`${play.base}/tv?look=pixel`)
  for (const p of [tv, small]) await waitLive(p, 'Host, scan first')
  await tvShot('waiting-pixel', 'the pixel stage, the fallback', tv, small)
} finally {
  for (const s of sockets.splice(0)) s.socket.disconnect()
  await closeBrowsers()
  await play.stop()
}

/* ---- Dev: the test tools ---- */
const dev = await openWorld({ appEnv: 'dev', name: 'dev.example.com', codes: ['742619'] })
try {
  const tv = await tvPage(1920, 1080)
  const small = await tvPage()
  const mia = await phonePage()
  const code = await startOnTv(dev, tv)
  await mia.goto(`${dev.base}/pair/${code}`)
  await press(mia, '#i-am-host')
  await type(mia, '#key', HOSTING_KEY)
  await press(mia, '#unlock')
  const room = await openTheLobby(mia, 'Mia')
  await small.goto(`${dev.base}/stage/${room}`)
  await phoneShot('test-tools', 'dev only: test tools', mia)
  await press(mia, '#host-bot-one')
  await waitLive(tv, '2 of 8 players')
  await press(mia, '#host-bot-one')
  for (const p of [tv, small]) {
    await waitLive(p, '3 of 8 players', 15_000)
    await p.waitFor('document.getElementById("stage").dataset.look === "painted"', 15_000)
  }
  await phoneShot('test-tools-ready', 'two bots make three', mia)
  await tvShot('dev-lobby', 'dev only: a lobby with test bots', tv, small)
} finally {
  await closeBrowsers()
  await dev.stop()
}

/* ---- The contact sheet ---- */
const WIDE = { w: 480, h: 270 }
const TALL = { w: 180, h: 320 }
const WIDTH = 2100
const data = shots.map((s) => ({ ...s, src: `data:image/png;base64,${fs.readFileSync(path.join(out, s.file)).toString('base64')}` }))
const sheet = await browser({ width: WIDTH, height: 900 })
try {
  await sheet.evaluate(`(async () => {
    document.body.style.cssText = 'margin:0;padding:20px;background:#15191d;color:#e8e8e8;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;width:${WIDTH}px;box-sizing:border-box'
    document.documentElement.style.background = '#15191d'
  })()`)
  for (const s of data) {
    const size = s.wide ? WIDE : TALL
    await sheet.evaluate(`(async () => {
      const f = document.createElement('figure')
      f.style.cssText = 'margin:0;width:${size.w}px'
      const i = new Image()
      i.src = ${JSON.stringify(s.src)}
      await i.decode()
      i.style.cssText = 'display:block;width:${size.w}px;height:${size.h}px'
      const c = document.createElement('figcaption')
      c.textContent = ${JSON.stringify(s.caption)}
      c.style.cssText = 'padding-top:6px;line-height:1.25'
      f.append(i, c)
      document.body.append(f)
    })()`)
  }
  const height = await sheet.evaluate<number>('Math.ceil(document.documentElement.scrollHeight)')
  await sheet.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  await sheet.screenshot(path.join(out, 'contact-sheet.png'))
} finally {
  await closeBrowsers()
}
console.log(`${shots.length} moments in ${path.relative(process.cwd(), out)}`)

/** "Open lobby" when the switch is already off. */
async function openTheLobbyWithout(phone: Page): Promise<void> {
  await press(phone, '#open')
  await waitVisible(phone, '#host-lobby', 15_000)
}
