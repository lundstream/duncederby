/**
 * Hold My Chalk, captured: an in-process dev server with seeded randomness serves the built client, a
 * Party room plays three rounds over real sockets with synthetic names, one player on a real phone page
 * (360 x 640) who presses the real Stop control, and one headless TV page per viewport is captured at
 * every beat of every reveal.
 *
 *   npm run build
 *   node --experimental-strip-types --no-warnings scripts/hold-my-chalk.ts [out=.captures/hold-my-chalk-polish] [look=pixel] [vp=1920x1080,1280x720] [record=yes] [motion=reduce] [sheet=no]
 *
 * Round 1 has stops on the desk and falls; in round 2 everybody falls (and the phone is reloaded while its chalk
 * rolls, before the edge); round 3 has a tie and a missing stop (and the phone is reloaded after its chalk went over
 * the edge). A TV loaded in the middle of round 1's reveal, and one whose painted art never arrives, are pictured too.
 * The time from each release until the TV's words give the verdict is measured and written to report.json.
 * `record=yes` also films round 1's reveal in real time from the TV's own canvas (reveal.webm).
 * Pictures, a report.json and one contact sheet go to the output folder (git- and docker-ignored). Every
 * browser is this script's own and is closed by its handle; the server exists only for this run.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Desk, generateDesk } from '../games/hold-my-chalk/desk.ts'
import { PHONE_W, STOP } from '../games/hold-my-chalk/layout.ts'
import { PACE, PAUSE_MS, ROLL_AT, rollEndOf, rollShownMs, TRANSITION_MS } from '../games/hold-my-chalk/beats.ts'
import { createGameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { C2S, type ControlSnapshot } from '../shared/src/protocol.ts'
import { createRoom, joinViewer, openHost, sleep, type ViewerClient } from './lib/clients.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './lib/cdp.mjs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const eq = a.indexOf('=')
    return eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, 'yes']
  }),
) as Record<string, string>
const OUT = path.resolve(args.out ?? path.join('.captures', 'hold-my-chalk-polish'))
const look = args.look ?? null
const viewports = (args.vp ?? '1920x1080,1280x720').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number)
  return { w: w as number, h: h as number, name: s }
})
fs.mkdirSync(OUT, { recursive: true })
for (const f of fs.readdirSync(OUT)) if (/\.(png|webm|json)$/.test(f)) fs.rmSync(path.join(OUT, f))

const ORGANIZER = 'hold-my-chalk-capture-organizer-token'
const clientDir = fileURLToPath(new URL('../client/dist', import.meta.url))
const ws = { transports: ['websocket' as const] }

/** Synthetic names; the first is the player on the real phone. */
const NAMES = ['Wilhelmina', 'Bartholomew', 'Maximiliano', 'Anastasia', 'Christopher', 'Gwendolyn', 'Fitzgerald', 'Ottoline']

/**
 * Presses per round in ms from the desk's last moment on it (edgeMs - 1): negative stays on the desk, positive
 * falls, null makes no entry. The first is the phone's, pressed on its Stop control (give it a wide margin).
 */
const PLAN: Array<Array<number | null>> = [
  [-420, -40, -130, -700, 60, 260, -1500, 5],
  [180, 20, 90, 150, 340, 520, 880, 1300],
  [900, -60, -60, -900, 120, -330, null, -1800],
]

interface PhonePage {
  waitFor(expr: string, ms?: number): Promise<void>
  evaluate<T = string>(expr: string): Promise<T>
  goto(url: string): Promise<void>
  send(method: string, params?: object): Promise<unknown>
  touch(type: string, x: number, y: number): Promise<void>
  screenshot(file: string): Promise<void>
  close(): Promise<void>
  errors: string[]
  requests: string[]
}

interface Shot {
  file: string
  caption: string
  wide: boolean
}
const shots: Shot[] = []
const report: Record<string, unknown> = { look, viewports: viewports.map((v) => v.name), rounds: [] as unknown[] }

let seq = 4242
const server = await createGameServer(
  { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: null, clientDir, organizerToken: ORGANIZER, maxRoomPlayers: 40 },
  {
    quiet: true,
    deps: {
      random32: () => {
        seq = (Math.imul(seq, 1103515245) + 12345) >>> 0
        return seq
      },
    },
  },
)

const tvs: Array<{ vp: (typeof viewports)[number]; page: PhonePage }> = []
let phone: PhonePage | null = null
const sockets: Array<{ socket: { disconnect(): unknown } }> = []

/** The TVs at one moment; the one without art only at the moments that show what the fallback looks like. */
async function tv(step: string, caption: string): Promise<void> {
  const fallback = /^1a$|^\de-|settled/.test(step) && /being played|settled/.test(caption)
  await Promise.all(
    tvs
      .filter(({ vp }) => fallback || !vp.name.endsWith('art-blocked'))
      .map(async ({ vp, page }) => {
        const file = `${step}-tv-${vp.name}.png`
        await page.screenshot(path.join(OUT, file))
        shots.push({ file, caption: `${caption} (TV ${vp.name})`, wide: true })
      }),
  )
}

async function onPhone(step: string, caption: string): Promise<void> {
  if (!phone) return
  const file = `${step}-phone.png`
  await phone.screenshot(path.join(OUT, file))
  shots.push({ file, caption: `${caption} (phone 360 x 640)`, wide: false })
}

/**
 * The reveal's beats for the pictures: the game's opening (beats.ts), then the studio's shared rhythm at the
 * game's PACE, and the desk's move to make room for the table. Only when to take a picture depends on it; the
 * pictures show what the TV drew.
 */
function momentsOf(rows: ReadonlyArray<{ place: number | null; entry: unknown }>, counted: boolean, desk: Desk) {
  const places = [...new Set(rows.filter((r) => r.place !== null && r.entry !== null).map((r) => r.place as number))].sort((a, b) => a - b)
  const rollEnd = rollEndOf(desk.edgeMs, places.length > 0)
  const race = counted && places.length > 1
  if (!race) return { rollEnd, race, batches: [] as Array<{ at: number }>, finalAt: rollEnd, verdictAt: rollEnd, settledAt: rollEnd + TRANSITION_MS }
  const namesAt = rollEnd + PAUSE_MS
  const count = Math.min(3, places.length - 2)
  const batches = Array.from({ length: count }, (_, i) => ({ at: namesAt + i * PACE.batch }))
  const finalAt = namesAt + count * PACE.batch
  const verdictAt = finalAt + PACE.verdict
  return { rollEnd, race, batches, finalAt, verdictAt, settledAt: verdictAt + Math.max(PACE.gavel, TRANSITION_MS) }
}

/** A TV page opened in the middle of a reveal, pictured once it has settled on what it shows. */
async function lateTv(url: string): Promise<void> {
  const page = (await launch({ width: 1280, height: 720, dpr: 1 })) as PhonePage
  try {
    await page.goto(url)
    await page.waitFor(`document.getElementById("stage").dataset.look === ${JSON.stringify(look === 'pixel' ? 'pixel' : 'painted')}`, 8000)
    await sleep(600)
    const file = '1e-late-tv-1280x720.png'
    await page.screenshot(path.join(OUT, file))
    shots.push({ file, caption: 'Round 1: a TV loaded during the roll lands on the settled verdict (TV 1280x720)', wide: true })
    report.late = { said: await page.evaluate('document.getElementById("live")?.textContent ?? ""'), errors: page.errors }
  } finally {
    await page.close()
  }
}

/** How long after the release the TV's words first give the verdict (its overall table), in ms; null if never within 15 s. */
async function verdictSeen(page: PhonePage, releasedAt: number): Promise<number | null> {
  for (let i = 0; i < 300; i++) {
    const said = await page.evaluate('document.getElementById("live")?.textContent ?? ""')
    if (said.includes('Overall:')) return Date.now() - releasedAt
    await sleep(50)
  }
  return null
}

/** Loads the phone's page again in the middle of its round, and waits for its input to be back. */
async function reloadPhone(p: PhonePage, url: string): Promise<void> {
  await p.goto(url)
  await p.waitFor('!!document.querySelector("#input canvas") && !document.getElementById("input").hidden', 8000)
  await sleep(300)
}

/** Taps the phone's Stop control: the moment the finger goes down is the press. */
async function tapStop(p: PhonePage): Promise<void> {
  const r = JSON.parse(await p.evaluate(`JSON.stringify(document.querySelector('#input canvas').getBoundingClientRect())`)) as {
    left: number
    top: number
    width: number
  }
  const k = r.width / PHONE_W
  await p.touch('touchStart', r.left + (STOP.x + STOP.w / 2) * k, r.top + (STOP.y + STOP.h / 2) * k)
  await p.touch('touchEnd', 0, 0)
}

try {
  const playlist = ['hold-my-chalk', 'hold-my-chalk', 'hold-my-chalk']
  const created = await createRoom(server.url, ORGANIZER, 'rehearsal', { preset: 'party', playlist, names: true })
  const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
  sockets.push(host)
  const stageUrl = `${server.url}/stage/${created.room}${look ? `?look=${look}` : ''}`
  for (const vp of viewports) {
    const page = (await launch({ width: vp.w, height: vp.h, dpr: 1, reducedMotion: args.motion === 'reduce' })) as PhonePage
    tvs.push({ vp, page })
    await page.goto(stageUrl)
  }
  // One more TV whose painted art never arrives: the pixel stage must take over.
  if (!look) {
    const blocked = (await launch({ width: 1280, height: 720, dpr: 1 })) as PhonePage
    await blocked.send('Network.setBlockedURLs', { urls: ['*studio*.webp'] })
    tvs.push({ vp: { w: 1280, h: 720, name: '1280x720-art-blocked' }, page: blocked })
    await blocked.goto(stageUrl)
  }
  // Seven players over sockets; the first name plays on a real phone page.
  const viewers: ViewerClient[] = []
  const phoneToken = 'a'.repeat(31) + '1'
  phone = (await launch({ width: 360, height: 640, dpr: 2, mobile: true })) as PhonePage
  await phone.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('duncederby-device', '${phoneToken}') } catch {}` })
  await phone.goto(`${server.url}/${created.room}`)
  await phone.evaluate(`(async () => {
    for (let i = 0; i < 100 && document.getElementById('name-form')?.hidden !== false; i++) await new Promise((r) => setTimeout(r, 50))
    const input = document.querySelector('#name-form input')
    if (input) { input.value = ${JSON.stringify(NAMES[0])}; document.getElementById('name-form').requestSubmit() }
    return ''
  })()`)
  for (const [i, name] of NAMES.slice(1).entries()) {
    const v = await joinViewer(server.url, created.room, `${(i + 2).toString(16)}`.padStart(32, 'b'), ws)
    await v.send(C2S.name, { name })
    viewers.push(v)
  }
  sockets.push(...viewers)
  await host.until((s) => (s.names ?? []).length === NAMES.length, 8000)
  await sleep(1500)
  await tv('00-lobby', 'Lobby')

  if (!(await host.start())?.ok) throw new Error('start refused')
  for (let n = 0; n < PLAN.length; n++) {
    const open: ControlSnapshot = await host.until((s) => s.phase === 'round-open' && s.game?.round?.number === n + 1, 8000)
    const round = open.game?.round
    if (!round) throw new Error('no round')
    const openedAt = Date.now()
    const desk: Desk = generateDesk(round.seed)
    const plan = PLAN[n] as Array<number | null>
    const at = (off: number): number => Math.max(0, desk.edgeMs - 1 + off)
    ;(report.rounds as unknown[]).push({ number: n + 1, seed: round.seed, desk, plan })
    const r = `${n + 1}`
    // The phone while the chalk rolls (on view), then once it is behind the books.
    await sleep(Math.max(0, 1400 - (Date.now() - openedAt)))
    if (n === 0) await onPhone(`${r}a`, 'Round 1: the chalk rolls, the Stop control below')
    await tv(`${r}a`, `Round ${r} being played`)
    const behind = Math.min(desk.booksMs + 350, desk.edgeMs - 200)
    await sleep(Math.max(0, behind - (Date.now() - openedAt)))
    if (n === 0) await onPhone(`${r}b`, 'Round 1: the chalk behind the books')
    const phoneUrl = `${server.url}/${created.room}`
    if (n === 1) {
      // Reloaded while the chalk rolls, before the edge: it must go on, not start again.
      await sleep(Math.max(0, 900 - (Date.now() - openedAt)))
      await reloadPhone(phone, phoneUrl)
      await onPhone(`${r}b`, 'Round 2: reloaded during the roll, the chalk goes on (no second try)')
    }
    if (n === 2) {
      // Reloaded after the chalk went over the edge: the phone says so.
      await sleep(Math.max(0, desk.edgeMs + 400 - (Date.now() - openedAt)))
      await reloadPhone(phone, phoneUrl)
      await onPhone(`${r}b`, 'Round 3: reloaded after the edge, the chalk has gone over')
    }
    // The phone presses Stop at its planned moment (its own clock started a little after the opening).
    const mine = plan[0] as number
    await sleep(Math.max(0, at(mine) - (Date.now() - openedAt)))
    await tapStop(phone)
    await sleep(700)
    if (n === 0) await onPhone(`${r}c`, 'Round 1: after Stop')
    for (const [i, v] of viewers.entries()) {
      const off = plan[i + 1]
      if (off === null || off === undefined) continue
      await v.send(C2S.submit, { played: round.played, submission: { elapsedMs: at(off) } })
    }
    await host.until((s) => s.phase === 'round-closed', 20_000)
    await sleep(800)
    await tv(`${r}d`, `Round ${r}: every stop is in`)
    let film: PhonePage | null = null
    if (args.record && n === 0) {
      film = tvs[0]?.page ?? null
      await film?.evaluate(`(() => {
        const r = new MediaRecorder(document.querySelector('canvas').captureStream(30), { mimeType: 'video/webm', videoBitsPerSecond: 12000000 })
        const parts = []
        r.ondataavailable = (e) => parts.push(e.data)
        window.__film = { r, parts, done: new Promise((res) => (r.onstop = res)) }
        r.start()
        return ''
      })()`)
      await sleep(600)
    }
    await host.advance()
    const shown = await host.until((s) => s.phase === 'revealed', 5000)
    const releasedAt = Date.now()
    const rv = shown.game?.points?.reveal
    if (!rv) throw new Error('no reveal')
    const t = momentsOf(rv.rows, rv.counted, desk)
    report.rounds = (report.rounds as Array<Record<string, unknown>>).map((x, i) => (i === n ? { ...x, timeline: t, rows: rv.rows } : x))
    const seen = verdictSeen((tvs[0] as { page: PhonePage }).page, releasedAt)
    const moments: Array<[number, string]> = [
      [180, 'the books slide away'],
      [ROLL_AT + Math.round(rollShownMs(desk.edgeMs) * 0.45), 'the chalks roll together'],
      [t.rollEnd + PAUSE_MS - 40, 'every chalk at rest, the edge close-up'],
      ...t.batches.map((b, i): [number, string] => [b.at + 150, `names, batch ${i + 1}`]),
      ...(t.race ? [[t.finalAt + 150, 'the two best together'] as [number, string]] : []),
      [t.verdictAt + Math.round(TRANSITION_MS / 2), 'the desk makes room for the table'],
      [t.settledAt + 900, 'the verdict, settled'],
    ]
    let late: Promise<void> | null = null
    for (const [ms, words] of moments) {
      await sleep(Math.max(0, releasedAt + ms - Date.now()))
      await tv(`${r}e-${String(ms).padStart(5, '0')}`, `Round ${r} reveal at ${(ms / 1000).toFixed(1)} s: ${words}`)
      // A TV page loaded while the chalks roll: it must land on the settled verdict, not replay the roll.
      if (n === 0 && words === 'the chalks roll together') late = lateTv(stageUrl)
    }
    await late
    const verdictMs = await seen
    // The phone's own entry: when it pressed on its own clock against when the script tapped (a reload must not reset it).
    const own = rv.rows.find((x) => x.label === NAMES[0])?.entry as { elapsedMs?: number } | null
    report.phonePresses = [...((report.phonePresses as unknown[]) ?? []), { round: n + 1, tappedAtMs: at(mine), phoneSaysMs: own?.elapsedMs ?? null }]
    report.rounds = (report.rounds as Array<Record<string, unknown>>).map((x, i) =>
      i === n ? { ...x, verdictSeenMs: verdictMs, settledAtMs: t.settledAt } : x,
    )
    if (film) {
      await sleep(1200)
      const webm = await film.evaluate(`(async () => {
        window.__film.r.stop()
        await window.__film.done
        const buf = new Uint8Array(await new Blob(window.__film.parts).arrayBuffer())
        let s = ''
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
        return btoa(s)
      })()`)
      fs.writeFileSync(path.join(OUT, 'reveal.webm'), Buffer.from(webm, 'base64'))
    }
    if (n < 2) await onPhone(`${r}f`, n === 0 ? 'Round 1 released: on the desk' : 'Round 2 released: over the edge, broken on the floor')
    await host.advance()
  }
  await host.until((s) => s.phase === 'finished', 5000)
  await sleep(3200)
  await tv('9-end', 'Final scores and the cap')
  await onPhone('9-end', 'Final scores')
  report.errors = [...tvs.map(({ vp, page }) => ({ vp: vp.name, errors: page.errors })), { vp: 'phone', errors: phone.errors }]
} finally {
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  for (const s of sockets) s.socket.disconnect()
  for (const { page } of tvs) await page.close()
  await phone?.close()
  await server.close()
}

/* ---- The contact sheet, in order ---- */
if (args.sheet !== 'no') {
  const WIDE = { w: 480, h: 270 }
  const TALL = { w: 180, h: 320 }
  const WIDTH = 2100
  const sheet = (await launch({ width: WIDTH, height: 900 })) as PhonePage
  try {
    await sheet.evaluate(`(() => {
      document.body.style.cssText = 'margin:0;padding:20px;background:#15191d;color:#e8e8e8;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;width:${WIDTH}px;box-sizing:border-box'
      document.documentElement.style.background = '#15191d'
      return ''
    })()`)
    for (const s of shots) {
      const size = s.wide ? WIDE : TALL
      const src = `data:image/png;base64,${fs.readFileSync(path.join(OUT, s.file)).toString('base64')}`
      await sheet.evaluate(`(async () => {
        const f = document.createElement('figure')
        f.style.cssText = 'margin:0;width:${size.w}px'
        const i = new Image()
        i.src = ${JSON.stringify(src)}
        await i.decode()
        i.style.cssText = 'display:block;width:${size.w}px;height:${size.h}px'
        const c = document.createElement('figcaption')
        c.textContent = ${JSON.stringify(s.caption)}
        c.style.cssText = 'padding-top:6px;line-height:1.25'
        f.append(i, c)
        document.body.append(f)
        return ''
      })()`)
    }
    const height = Number(await sheet.evaluate('String(Math.ceil(document.documentElement.scrollHeight))'))
    await sheet.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height, deviceScaleFactor: 1, mobile: false })
    await sleep(500)
    await sheet.screenshot(path.join(OUT, 'contact-sheet.png'))
  } finally {
    await sheet.close()
  }
}
fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify(shots, null, 2))
console.log(`${shots.length} pictures in ${path.relative(process.cwd(), OUT)}`)
