/**
 * The painted Party TV in real browsers, against the production build:
 *
 *   npm run build && npm run verify:party-tv [only=surfaces,fallback,reveal,reload,match,rooms,weight]
 *
 * In-process servers with seeded randomness serve client/dist; rooms are played over real sockets with
 * synthetic names. Parts:
 * - surfaces: which pages ask for painted files (the Party TV of a game that opts in) and which
 *   never do (phone, controls with their stage copy, solo, Stream, Try, another game, ?look=pixel);
 * - fallback: blocked art, slow art, a reload, a mixed playlist in both directions, a late load
 *   after the game changed;
 * - reveal: the sequence by its beats, through repeated snapshots, a lost connection, a tab in the
 *   background, an early Next and reduced motion; the verdict a minute later, with nothing drawn; rounds
 *   without a race; the end;
 * - reload: a fresh page in every beat as a sequence of frames, with fast, held, late and blocked art;
 * - match: Next pressed twice, the last round held, and a second match from zero;
 * - rooms: eight server-run bots, a playing organizer with seven, and what a player's phone and the
 *   organizer's controls say;
 * - weight: bytes from a cold cache to the first settled result, and on to the end of the match.
 * Every browser and server is this script's own and is closed by its handle.
 */
import { fileURLToPath } from 'node:url'
import { bestCut, generateCake } from '../games/half-baked/cake.ts'
import { createGameServer, type GameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { C2S } from '../shared/src/protocol.ts'
import { createRoom, type HostClient, joinViewer, openHost, sendCut, sleep, type ViewerClient } from './lib/clients.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './lib/cdp.mjs'

const ORGANIZER = 'party-tv-check-organizer-token'
const ADMIN = 'party-tv-check-admin-token'
const clientDir = fileURLToPath(new URL('../client/dist', import.meta.url))
const ws = { transports: ['websocket' as const] }
const only =
  process.argv
    .slice(2)
    .find((a) => a.startsWith('only='))
    ?.slice(5)
    .split(',') ?? null

let failed = 0
function check(ok: boolean, name: string, detail = ''): void {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` (${detail})`}`)
}

/** What the script uses of a page of lib/cdp.mjs. */
interface Page {
  goto(url: string): Promise<void>
  evaluate<T = string>(expr: string): Promise<T>
  waitFor(expr: string, ms?: number): Promise<void>
  send<T = unknown>(method: string, params?: object): Promise<T>
  on(method: string, fn: (p: never) => void): void
  screenshot(file: string): Promise<void>
  close(): Promise<void>
  errors: string[]
  requests: string[]
}

const PAINTED = /\.webp($|\?)|\/party-studio-|\/painted-/
const paintedRequests = (p: Page): string[] => p.requests.filter((u) => PAINTED.test(u))
const lookOf = (p: Page): Promise<string> => p.evaluate('document.getElementById("stage").dataset.look ?? ""')
const live = (p: Page): Promise<string> => p.evaluate('document.getElementById("live").textContent')
const waitLook = (p: Page, look: string): Promise<void> => p.waitFor(`document.getElementById("stage").dataset.look === "${look}"`, 8000)

async function serve(limits: { maxStagesPerRoom?: number } = {}): Promise<GameServer> {
  let seq = 31337
  return createGameServer(
    {
      ...DEFAULTS,
      appEnv: 'dev',
      port: 0,
      host: '127.0.0.1',
      logDir: null,
      clientDir,
      organizerToken: ORGANIZER,
      adminToken: ADMIN,
      maxRoomPlayers: 40,
      ...limits,
    },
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
}

interface Party {
  room: string
  secret: string
  host: HostClient
  viewers: ViewerClient[]
  /** Every player makes an entry in the open round: a cut at an offset from the best one, or the game's own plain entry. */
  enter(offsets?: number[]): Promise<void>
  close(): void
}

async function party(server: GameServer, playlist: string[], names = ['Anna', 'Bo', 'Cid']): Promise<Party> {
  const created = await createRoom(server.url, ORGANIZER, 'rehearsal', { preset: 'party', playlist, names: true })
  const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
  const viewers: ViewerClient[] = []
  for (const [i, name] of names.entries()) {
    const v = await joinViewer(server.url, created.room, (i + 1).toString(16).padStart(32, 'b'), ws)
    await v.send(C2S.name, { name })
    viewers.push(v)
  }
  return {
    room: created.room,
    secret: created.secret,
    host,
    viewers,
    async enter(offsets = [1, -5, 12]) {
      const r = host.last?.game?.round
      if (!r) throw new Error('no round')
      if (r.game === 'half-baked') {
        const cake = generateCake(r.seed)
        const best = bestCut(cake).cut
        for (const [i, v] of viewers.entries()) await sendCut(v, r.played, Math.max(0, Math.min(cake.width, best + (offsets[i % offsets.length] as number))))
      } else {
        const task = r.task as { pictures?: Array<{ id: string }> }
        for (const v of viewers) {
          if (task.pictures) await v.send(C2S.submit, { played: r.played, submission: { picture: task.pictures[0]?.id } })
          else {
            await v.send(C2S.act, { played: r.played, action: { type: 'call' } })
            await v.send(C2S.act, { played: r.played, action: { type: 'answer', index: 0, yes: true } })
            await v.send(C2S.submit, { played: r.played, submission: {} })
          }
        }
      }
      // A page that joined without entering keeps the round open to the end of its clock.
      await host.until((s) => s.phase === 'round-closed', 100_000)
    },
    close() {
      host.socket.disconnect()
      for (const v of viewers) v.socket.disconnect()
    },
  }
}

const tv = async (server: GameServer, room: string, query = ''): Promise<Page> => {
  const page = (await launch({ width: 1280, height: 720 })) as Page
  // Anything a page does not handle itself is kept for the checks.
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__unhandled = []; addEventListener("unhandledrejection", (e) => window.__unhandled.push(String(e.reason)))',
  })
  await page.goto(`${server.url}/stage/${room}${query}`)
  return page
}

async function surfaces(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  const open = async (o: object, path: string): Promise<Page> => {
    const p = (await launch(o)) as Page
    pages.push(p)
    await p.goto(`${server.url}${path}`)
    return p
  }
  try {
    const p = await party(server, ['half-baked'])
    const stage = await tv(server, p.room)
    pages.push(stage)
    const pixel = await tv(server, p.room, '?look=pixel')
    pages.push(pixel)
    const phone = await open({ width: 360, height: 640, dpr: 2, mobile: true }, `/${p.room}`)
    const control = await open({ width: 1280, height: 900 }, `/control/${p.room}#k=${p.secret}`)
    const solo = await open({ width: 360, height: 640, dpr: 2, mobile: true }, '/solo/half-baked/1')
    const other = await party(server, ['judge-rule'])
    const otherTv = await tv(server, other.room)
    pages.push(otherTv)
    const created = await createRoom(server.url, ORGANIZER, 'rehearsal', { preset: 'stream', playlist: ['half-baked'] })
    const streamHost = await openHost(server.url, created.room, { secret: created.secret, token: 'e'.repeat(32) }, ws)
    const streamViewer = await joinViewer(server.url, created.room, 'f'.repeat(32), ws)
    const stream = await tv(server, created.room)
    pages.push(stream)
    const login = await open({ width: 1280, height: 900 }, '/try')
    await login.evaluate(
      `fetch('/stats/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=${ADMIN}' }).then((r) => r.status)`,
    )
    await login.goto(`${server.url}/try`)
    await sleep(1500)

    await waitLook(stage, 'painted')
    check(paintedRequests(stage).length >= 11, `the Party TV asks for the painted studio (${paintedRequests(stage).length} files)`)
    await p.host.start()
    await other.host.start()
    await streamHost.start()
    await sleep(1200)
    await p.enter()
    await other.enter()
    const sr = streamHost.last?.game?.round
    if (sr) await sendCut(streamViewer, sr.played, 40)
    await streamHost.cut(44)
    await sleep(1000)
    await p.host.advance()
    await other.host.advance()
    await streamHost.advance()
    await sleep(1500)
    for (const [name, page] of [
      ['a player phone', phone],
      ['the controls with their stage copy', control],
      ['solo play', solo],
      ['a Stream stage of the same game', stream],
      ['the Try page', login],
      ['a Party TV of another game', otherTv],
      ['the pixel override', pixel],
    ] as const) {
      const asked = paintedRequests(page)
      check(asked.length === 0, `no painted request from ${name}, through a round and its reveal`, asked.join(' '))
    }
    check((await lookOf(pixel)) === 'pixel' && (await live(pixel)).startsWith('Round 1:'), 'the pixel override shows the pixel stage with the result')
    await pixel.goto(`${server.url}/stage/${p.room}?look=pixel`)
    await sleep(1200)
    check(paintedRequests(pixel).length === 0 && (await lookOf(pixel)) === 'pixel', 'and still after a reload')
    check((await stage.evaluate<number>('document.querySelectorAll("canvas").length')) === 1, 'the painted look uses the same canvas: no second one')
    p.close()
    other.close()
    streamHost.socket.disconnect()
    streamViewer.socket.disconnect()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

async function fallback(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  try {
    // Art that cannot be loaded: a whole match on the pixel stage.
    {
      const p = await party(server, ['half-baked', 'half-baked'])
      const page = (await launch({ width: 1280, height: 720 })) as Page
      pages.push(page)
      await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.__unhandled = []; addEventListener("unhandledrejection", (e) => window.__unhandled.push(String(e.reason)))',
      })
      await page.send('Network.setBlockedURLs', { urls: ['*judge-raised*'] })
      await page.goto(`${server.url}/stage/${p.room}`)
      await sleep(1500)
      const box = await page.evaluate('JSON.stringify(document.querySelector("canvas").getBoundingClientRect())')
      const seen: string[] = []
      const note = async (): Promise<void> => {
        seen.push(`${await lookOf(page)}:${(await live(page)).slice(0, 24)}`)
      }
      await note()
      await p.host.start()
      for (let i = 0; i < 2; i++) {
        await sleep(500)
        await note()
        await p.enter()
        await sleep(500)
        await note()
        await p.host.advance()
        await sleep(900)
        await note()
        if (i === 0) await page.screenshot('.verify/party-tv-fallback-blocked.png')
        await p.host.advance()
      }
      await sleep(2600)
      await note()
      check(seen.length === 8 && seen.every((s) => s.startsWith('pixel:')), 'one blocked picture: the whole match stays on the pixel stage', seen.join(' | '))
      check(seen[3]?.includes('Round 1:') === true && (seen.at(-1) ?? '').includes('wins'), 'and shows its results and its end', seen.join(' | '))
      check((await page.evaluate('JSON.stringify(document.querySelector("canvas").getBoundingClientRect())')) === box, 'and its bounds never change')
      check(
        (await page.evaluate('JSON.stringify(window.__unhandled)')) === '[]' && !page.errors.some((e) => e.startsWith('exception')),
        'and nothing is left unhandled',
        page.errors.join(' | '),
      )
      p.close()
    }
    // Slow art: released at chosen moments.
    const slow = async (playlist: string[]): Promise<{ p: Party; page: Page; release: () => Promise<void> }> => {
      const p = await party(server, playlist)
      const page = (await launch({ width: 1280, height: 720 })) as Page
      pages.push(page)
      const held: string[] = []
      let open = false
      page.on('Fetch.requestPaused', (e: never) => {
        const id = (e as { requestId: string }).requestId
        if (open) void page.send('Fetch.continueRequest', { requestId: id })
        else held.push(id)
      })
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*.webp' }] })
      await page.goto(`${server.url}/stage/${p.room}`)
      return {
        p,
        page,
        async release() {
          open = true
          for (const id of held) await page.send('Fetch.continueRequest', { requestId: id })
          await sleep(1500)
        },
      }
    }
    {
      const { p, page, release } = await slow(['half-baked', 'half-baked'])
      await sleep(800)
      const lobby = await lookOf(page)
      await p.host.start()
      await sleep(600)
      await release()
      const aiming = await lookOf(page)
      await p.enter()
      await sleep(500)
      const closed = await lookOf(page)
      check(
        lobby === 'pixel' && aiming === 'pixel' && closed === 'painted',
        'slow art that arrives while players aim waits for the closed round',
        `${lobby}, ${aiming}, ${closed}`,
      )
      check((await live(page)).includes('Closed'), 'and the closed round says the same')
      p.close()
    }
    {
      const { p, page, release } = await slow(['half-baked', 'half-baked'])
      await p.host.start()
      await sleep(600)
      await p.enter()
      await sleep(1000)
      await p.host.advance()
      await sleep(600)
      await release()
      const reveal = await lookOf(page)
      await p.host.advance()
      await sleep(600)
      const next = await lookOf(page)
      check(reveal === 'pixel' && next === 'painted', 'slow art that arrives during a reveal waits for the next round', `${reveal}, ${next}`)
      // A fresh page in the middle of a running round starts with pixels and keeps them until the round closes.
      await page.goto(`${server.url}/stage/${p.room}`)
      await sleep(1500)
      const reloaded = await lookOf(page)
      await p.enter()
      await sleep(500)
      check(reloaded === 'pixel' && (await lookOf(page)) === 'painted', 'a reload while players aim keeps the pixel stage until the round closes', reloaded)
      p.close()
    }
    {
      // Late art after the room moved on to another game never brings the first one back.
      const { p, page, release } = await slow(['half-baked', 'judge-rule', 'half-baked'])
      await p.host.start()
      await sleep(500)
      await p.enter()
      await sleep(1000)
      await p.host.advance()
      await sleep(1000)
      await p.host.advance()
      await sleep(500)
      await release()
      const words = await live(page)
      check((await lookOf(page)) === 'pixel' && words.includes("The Judge's Rule"), 'a late load after the game changed leaves the new game alone', words)
      await p.enter()
      await sleep(1000)
      const closed = await lookOf(page)
      await p.host.advance()
      await sleep(1000)
      const reveal = await lookOf(page)
      await p.host.advance()
      await sleep(600)
      const third = await lookOf(page)
      await p.enter()
      await sleep(1000)
      await p.host.advance()
      await sleep(1000)
      const painted = await lookOf(page)
      await p.host.advance()
      await sleep(800)
      const end = await lookOf(page)
      check(
        [closed, reveal, third, painted, end].join() === 'pixel,pixel,painted,painted,pixel',
        "a mixed playlist: each round has its own game's look in both directions, and the shared end is today's",
        [closed, reveal, third, painted, end].join(),
      )
      check(
        (await page.evaluate('JSON.stringify(window.__unhandled ?? [])')) === '[]' && page.errors.length === 0,
        'without an error on the page',
        page.errors.join(' | '),
      )
      p.close()
    }
    {
      const p = await party(server, ['half-baked', 'judge-rule'])
      const page = await tv(server, p.room)
      pages.push(page)
      await sleep(1500)
      check((await lookOf(page)) === 'pixel', "a mixed playlist's lobby stays as it is today")
      p.close()
    }
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

/** A log of every change of the live region with the time since the reveal began on that page. */
const WATCH = `(() => {
  const el = document.getElementById('live')
  window.__said = []
  window.__watch?.disconnect()
  window.__watch = new MutationObserver(() => window.__said.push([performance.now(), el.textContent]))
  window.__watch.observe(el, { childList: true, characterData: true, subtree: true })
  return ''
})()`
const said = async (p: Page): Promise<Array<[number, string]>> => JSON.parse(await p.evaluate('JSON.stringify(window.__said)'))

/** Which beat a sentence of the live region belongs to, in order. */
const BEATS: Array<[string, RegExp]> = [
  ['cuts', /cuts on the cake/],
  ['best', /the best cut is on the cake/],
  ['names', /: the cuts of /],
  ['comparison', /the final comparison/],
  ['verdict', /Overall: 1st /],
]
const beatOf = (words: string): string => BEATS.find(([, re]) => re.test(words))?.[0] ?? words.slice(0, 30)

async function reveal(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  const reopen = async (p: Party): Promise<void> => {
    await sleep(900)
    await p.host.advance()
    await p.host.until((s) => s.phase === 'round-open', 5000)
    await sleep(500)
  }
  try {
    const names = ['Anna', 'Bo', 'Cid', 'Dee', 'Eve']
    const cuts = [1, -5, 12, -20, 24]
    const p = await party(server, Array(6).fill('half-baked'), names)
    const page = await tv(server, p.room)
    pages.push(page)
    const calm = (await launch({ width: 1280, height: 720, reducedMotion: true })) as Page
    pages.push(calm)
    await calm.goto(`${server.url}/stage/${p.room}`)
    await waitLook(page, 'painted')
    await waitLook(calm, 'painted')
    await p.host.start()
    await sleep(500)

    // The beats, with a snapshot sent again and again in the middle (a player who comes and goes).
    await p.enter(cuts)
    await sleep(1000)
    for (const x of [page, calm]) await x.evaluate(WATCH)
    await p.host.advance()
    for (let i = 0; i < 5; i++) {
      const again = await joinViewer(server.url, p.room, 'a1'.repeat(16), ws)
      await sleep(300)
      again.socket.disconnect()
      await sleep(250)
    }
    await sleep(3200)
    const list = await said(page)
    const start = list[0]?.[0] ?? 0
    const beats = list.map(([t, w]) => [beatOf(w), Math.round(t - start)] as const)
    const order = [...new Set(beats.map(([b]) => b))]
    check(order.join() === 'cuts,best,names,comparison,verdict', 'the beats come in order, and the verdict is the last one', order.join())
    check(beats.filter(([b]) => b === 'verdict').length === 1, 'the settled outcome is announced once', JSON.stringify(beats))
    check(
      beats.every(([b], i) => i === 0 || order.indexOf(b) >= order.indexOf((beats[i - 1] as readonly [string, number])[0])),
      'repeated snapshots neither restart nor reverse them',
      JSON.stringify(beats),
    )
    const when = Object.fromEntries([...beats].reverse()) as Record<string, number>
    const near = (b: string, ms: number): boolean => Math.abs((when[b] ?? -9999) - ms) <= 140
    // Five places: three batches at 1600, 2100 and 2600, the comparison at 3100.
    check(near('best', 800) && near('names', 1600) && near('comparison', 3100) && near('verdict', 3700), 'at 800, 1600, 3100 and 3700 ms', JSON.stringify(when))
    const early = list.filter(([, w]) => beatOf(w) !== 'verdict')
    check(
      early.every(
        ([, w]) => (!['cuts', 'best'].includes(beatOf(w)) || names.every((n) => !w.includes(n))) && !/\+\d|total|\d(st|nd|rd|th)\b|losest|urthest/.test(w),
      ),
      'no name, place, score or verdict reaches a screen reader before its beat',
      JSON.stringify(early),
    )
    const calmOrder = [...new Set((await said(calm)).map(([, w]) => beatOf(w)))]
    check(calmOrder.join() === order.join(), 'reduced motion tells the same beats', calmOrder.join())

    // Reduced motion is still while the gavel would move; the other page is not.
    await reopen(p)
    await p.enter(cuts)
    await sleep(900)
    const pixels = (x: Page): Promise<string> =>
      x.evaluate(
        "(async () => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const h = await crypto.subtle.digest('SHA-256', d); return [...new Uint8Array(h)].map((b) => b.toString(16)).join('') })()",
      )
    const inPage = (ms: number): string =>
      `new Promise((res) => { const el = document.getElementById('live'); const go = () => setTimeout(() => res('ok'), ${ms}); if (/\\+[\\d.]+/.test(el.textContent)) go(); else new MutationObserver((_, o) => { if (/\\+[\\d.]+/.test(el.textContent)) { o.disconnect(); go() } }).observe(el, { childList: true, characterData: true, subtree: true }) })`
    await p.host.advance()
    const [moving, still] = await Promise.all(
      [page, calm].map(async (x) => {
        await x.evaluate(inPage(180))
        const a = await pixels(x)
        await sleep(700)
        return a === (await pixels(x))
      }),
    )
    check(moving === false && still === true, 'the gavel moves once; with reduced motion nothing does', `${moving}, ${still}`)

    // The verdict stands: the same pixels 1.5, 10 and 60 s after it, and no frame is drawn in between.
    const verdict = Date.now()
    const until = async (ms: number): Promise<void> => sleep(Math.max(0, verdict + ms - Date.now()))
    await until(1500)
    await page.evaluate(`(() => {
      const p = CanvasRenderingContext2D.prototype
      window.__drawn = 0
      for (const k of ['drawImage', 'fillRect', 'fillText', 'clearRect']) { const was = p[k]; p[k] = function (...a) { window.__drawn++; return was.apply(this, a) } }
      return ''
    })()`)
    const stands: string[] = []
    for (const ms of [1500, 10_000, 60_000]) {
      await until(ms)
      stands.push(await pixels(page))
      await page.screenshot(`.verify/party-tv-verdict-plus-${ms}.png`)
    }
    const said60 = await live(page)
    check(
      new Set(stands).size === 1 && beatOf(said60) === 'verdict',
      'the verdict stands unchanged 1.5, 10 and 60 s after it',
      `${stands.map((x) => x.slice(0, 8)).join()} ${said60}`,
    )
    const drawn = await page.evaluate<number>('window.__drawn')
    check(drawn === 0, 'and nothing is drawn while it stands', `${drawn} calls in a minute`)

    // The TV loses its connection in the middle of a reveal.
    await reopen(p)
    const mine = new Set(server.io.sockets.sockets.keys())
    await page.goto(`${server.url}/stage/${p.room}`)
    await sleep(800)
    await p.enter(cuts)
    await waitLook(page, 'painted')
    await page.evaluate(WATCH)
    await sleep(900)
    await p.host.advance()
    await sleep(1000)
    for (const [id, x] of server.io.sockets.sockets) if (!mine.has(id)) x.conn.close()
    await sleep(5500)
    const after = [...new Set((await said(page)).map(([, w]) => beatOf(w)))]
    check(after.join() === order.join(), 'a lost connection in the middle of a reveal: the sequence goes on where it should be', after.join())

    // A tab in the background: caught up in the first frame it draws again.
    await reopen(p)
    await p.enter(cuts)
    await sleep(900)
    await page.evaluate(WATCH)
    await p.host.advance()
    await sleep(500)
    // Another tab in front of it: the stage is hidden and gets no frames.
    const { targetId } = await page.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' })
    await page.send('Target.activateTarget', { targetId })
    await sleep(6000)
    const hidden = await page.evaluate('document.visibilityState')
    const away = (await said(page)).map(([, w]) => beatOf(w))
    await page.send('Page.bringToFront')
    await sleep(250)
    await page.send('Target.closeTarget', { targetId })
    const resumed = (await said(page)).map(([, w]) => beatOf(w))
    check(
      hidden === 'hidden' && !away.includes('verdict') && resumed.slice(away.length).join() === 'verdict',
      'a tab that comes back is at the verdict at once, without playing the rest',
      `${hidden}: ${away.join()} then ${resumed.slice(away.length).join()}`,
    )

    // An early Next: the new round takes the screen and nothing of the reveal comes back.
    await reopen(p)
    await p.enter(cuts)
    await sleep(900)
    await page.evaluate(WATCH)
    const t0 = Date.now()
    await p.host.advance()
    await p.host.advance()
    await p.host.until((s) => s.phase === 'round-open', 5000)
    const took = Date.now() - t0
    await sleep(5500)
    const later = (await said(page)).map(([, w]) => w)
    const opened = later.findIndex((w) => w.startsWith('Round 6 of 6'))
    check(
      opened > 0 && later.slice(opened).every((w) => w.startsWith('Round 6 of 6')),
      `Next after ${took} ms ends the sequence for good`,
      later.slice(Math.max(0, opened - 1), opened + 3).join(' | '),
    )
    check((await lookOf(page)) === 'painted', 'and the next round is painted')
    await p.enter(cuts)
    await sleep(900)
    await p.host.advance()
    await sleep(5600)
    check(
      !(await live(page)).includes('cap') && beatOf(await live(page)) === 'verdict',
      'after the last round the verdict waits for the organizer: no cap before the end',
      await live(page),
    )
    await p.host.advance()
    await sleep(700)
    const first = await live(page)
    await sleep(2000)
    check(
      / wins\.$/.test(first) && /wears the cap\.$/.test(await live(page)),
      'at the end the winner comes first, then the cap on a clear last place',
      `${first} | ${await live(page)}`,
    )
    // Navigating away cuts the old page's socket, and the browser logs that.
    const errors = [...page.errors, ...calm.errors].filter((e) => !/Back-Forward Cache|WebSocket is closed/.test(e))
    check(errors.length === 0, 'no errors on either page', errors.join(' | '))
    p.close()

    // Rounds without a race, and an end with a shared last place.
    const q = await party(server, ['half-baked', 'half-baked', 'half-baked'])
    const small = await tv(server, q.room)
    pages.push(small)
    await waitLook(small, 'painted')
    await q.host.start()
    await sleep(500)
    const plain = async (offsets: number[]): Promise<string[]> => {
      const r = q.host.last?.game?.round
      if (!r) throw new Error('no round')
      const cake = generateCake(r.seed)
      const best = bestCut(cake).cut
      for (const [i, o] of offsets.entries()) await sendCut(q.viewers[i] as ViewerClient, r.played, best + o)
      await q.host.until((s) => s.phase === 'round-closed', 20_000)
      await sleep(900)
      await small.evaluate(WATCH)
      await q.host.advance()
      await sleep(2500)
      return (await said(small)).map(([, w]) => w)
    }
    const tied = await plain([3, 3, 3])
    check(
      tied.length === 1 && /All cuts tied\. Overall: 1st Anna \+1, total 1; 1st Bo \+1, total 1; 1st Cid \+1, total 1\./.test(tied[0] ?? ''),
      'all tied: the shared result at once',
      tied.join(' | '),
    )
    await reopen(q)
    const one = await plain([3])
    check(
      one.length === 1 && /Only cut · Anna [\d.]+% \/ [\d.]+%\. No cut · Bo and Cid\. Overall: 1st Anna \+2, total 3;/.test(one[0] ?? ''),
      'one valid cut: its result at once',
      one.join(' | '),
    )
    await reopen(q)
    const none = await plain([])
    check(
      none.length === 1 && /No cuts this round\. Overall: 1st Anna no entry, total 3;/.test(none[0] ?? ''),
      'nobody cut: the outcome at once',
      none.join(' | '),
    )
    await sleep(900)
    await q.host.advance()
    await sleep(2800)
    check(/Anna wins\. Shared last place\. Nobody wears the cap\./.test(await live(small)), 'a shared last place: nobody wears the cap', await live(small))
    await small.screenshot('.verify/party-tv-shared-last.png')
    q.close()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

/**
 * Records what a page shows from its very first moment: every look and every sentence, and the canvas's
 * look at each change. It is there before any script of the page runs.
 */
const RECORD = `(() => {
  window.__looks = []
  window.__heard = []
  const look = () => { const el = document.getElementById('stage'); const l = el && el.dataset.look; if (l && window.__looks.at(-1) !== l) window.__looks.push(l) }
  const hear = () => { const el = document.getElementById('live'); const t = el && el.textContent; if (t && window.__heard.at(-1) !== t) window.__heard.push(t) }
  new MutationObserver(() => { look(); hear() }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-look'] })
})()`
const looks = (p: Page): Promise<string[]> => p.evaluate('JSON.stringify(window.__looks)').then((s) => JSON.parse(s))
const heard = (p: Page): Promise<string[]> => p.evaluate('JSON.stringify(window.__heard)').then((s) => JSON.parse(s))

/** A page that comes to a released result: in every beat, and with art that is fast, held, late or blocked. */
async function reload(): Promise<void> {
  // More pages than a room takes stages in real use (four).
  const server = await serve({ maxStagesPerRoom: 20 })
  const pages: Page[] = []
  const fresh = async (): Promise<Page> => {
    const page = (await launch({ width: 1280, height: 720 })) as Page
    pages.push(page)
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD })
    return page
  }
  try {
    const p = await party(server, ['half-baked', 'half-baked', 'half-baked'], ['Anna', 'Bo', 'Cid', 'Dee', 'Eve'])
    const stageUrl = `${server.url}/stage/${p.room}`
    const beats = [200, 1100, 1800, 3300, 3900, 9000]
    // Every page has been on the stage before, so this is a reload with a warm cache.
    const visitors: Page[] = []
    for (const _ of beats) {
      const page = await fresh()
      await page.goto(stageUrl)
      await waitLook(page, 'painted')
      await page.goto('about:blank')
      visitors.push(page)
    }
    await p.host.start()
    await sleep(500)
    await p.enter([1, -5, 12, -20, 24])
    await sleep(900)
    const t0 = Date.now()
    await p.host.advance()
    const frames = await Promise.all(
      beats.map(async (ms, i) => {
        const page = visitors[i] as Page
        await sleep(Math.max(0, t0 + ms - Date.now()))
        await page.send('Page.navigate', { url: stageUrl })
        // A sequence of frames, not only the last one.
        const shots: string[] = []
        const from = Date.now()
        for (let n = 0; Date.now() - from < 2600; n++) {
          const file = `.verify/reload/beat-${ms}-${String(n).padStart(2, '0')}.png`
          // While the old page goes and the new one comes there is a moment without any page.
          const ok = await page.screenshot(file).then(
            () => true,
            () => false,
          )
          if (ok) shots.push(`${Date.now() - from} ms`)
        }
        return { ms, shots, looks: await looks(page), heard: await heard(page), end: await page.evaluate<string>(DIGEST) }
      }),
    )
    for (const f of frames) {
      const wrong = f.looks.filter((l) => l !== 'loading' && l !== 'painted')
      const result = f.heard.filter((w) => beatOf(w) === 'verdict')
      check(
        wrong.length === 0 &&
          f.looks.at(-1) === 'painted' &&
          result.length === 1 &&
          f.heard.every((w) => beatOf(w) === 'verdict' || w === 'Loading the stage.'),
        `loaded again ${f.ms} ms into the reveal: straight to the settled result, no pixels and no sequence (${f.shots.length} frames)`,
        `${f.looks.join()} / ${f.heard.join(' | ')}`,
      )
    }
    check(new Set(frames.map((f) => f.end)).size === 1, 'and all of them show the same settled picture', frames.map((f) => f.end.slice(0, 8)).join())

    // Art that is held: a neutral picture, then the settled result, or the pixel stage for good.
    const hold = async (): Promise<{ page: Page; release: () => Promise<void> }> => {
      const page = await fresh()
      const held: string[] = []
      let open = false
      page.on('Fetch.requestPaused', (e: never) => {
        const id = (e as { requestId: string }).requestId
        if (open) void page.send('Fetch.continueRequest', { requestId: id })
        else held.push(id)
      })
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*.webp' }] })
      await page.goto(stageUrl)
      return {
        page,
        async release() {
          open = true
          for (const id of held) await page.send('Fetch.continueRequest', { requestId: id })
        },
      }
    }
    const slow = await hold()
    await sleep(1500)
    const neutral = [await lookOf(slow.page), await live(slow.page)].join()
    await slow.page.screenshot('.verify/reload/held-neutral.png')
    await slow.release()
    await waitLook(slow.page, 'painted')
    await sleep(300)
    check(
      neutral === 'loading,Loading the stage.' &&
        (await slow.page.evaluate(DIGEST)) === frames[0]?.end &&
        (await looks(slow.page)).join() === 'loading,painted',
      'held art: a neutral picture without a result, then the settled result',
      `${neutral} / ${(await looks(slow.page)).join()}`,
    )
    const never = await hold()
    await sleep(4500)
    const waiting = await lookOf(never.page)
    await sleep(2600)
    const gaveUp = [await lookOf(never.page), (await live(never.page)).slice(0, 12)].join()
    await never.release()
    await sleep(2000)
    check(
      waiting === 'loading' && gaveUp === 'pixel,Round 1: Ann' && (await looks(never.page)).join() === 'loading,pixel',
      'art that never comes: the pixel result after 6 s, kept when the art arrives after all',
      `${waiting} / ${gaveUp} / ${(await looks(never.page)).join()}`,
    )
    const blocked = await fresh()
    await blocked.send('Network.setBlockedURLs', { urls: ['*judge-raised*'] })
    await blocked.goto(stageUrl)
    await sleep(1200)
    check(
      (await lookOf(blocked)) === 'pixel' && (await live(blocked)).startsWith('Round 1: Anna'),
      'a picture that fails: the pixel result at once, without waiting out the bound',
      `${(await looks(blocked)).join()} / ${await live(blocked)}`,
    )
    const forced = await fresh()
    await forced.goto(`${stageUrl}?look=pixel`)
    await sleep(800)
    check((await looks(forced)).join() === 'pixel' && paintedRequests(forced).length === 0, '?look=pixel never waits', (await looks(forced)).join())

    // The next round is played as usual on a page that came late to this one.
    const late = visitors[0] as Page
    await p.host.advance()
    await p.host.until((s) => s.phase === 'round-open', 5000)
    await sleep(500)
    const next = [await lookOf(never.page), await lookOf(blocked), await lookOf(late)].join()
    check(next === 'painted,pixel,painted', 'the next round starts anew: painted where the art is there by now, pixels where it failed', next)
    await p.enter([1, -5, 12, -20, 24])
    await sleep(900)
    await late.evaluate(WATCH)
    await p.host.advance()
    await sleep(4600)
    const told = [...new Set((await said(late)).map(([, w]) => beatOf(w)))].join()
    check(told === 'cuts,best,names,comparison,verdict', 'and its reveal plays from the first beat', told)
    p.close()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

const DIGEST =
  "(async () => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const h = await crypto.subtle.digest('SHA-256', d); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('') })()"

/** Next means one step, however often it is pressed; the last round is held; a second match starts from zero. */
async function match(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  try {
    const p = await party(server, ['half-baked', 'half-baked'], ['Anna', 'Bo', 'Cid'])
    const page = await tv(server, p.room)
    pages.push(page)
    await waitLook(page, 'painted')
    await p.host.start()
    await sleep(500)
    const totals = async (): Promise<string> => [...(await live(page)).matchAll(/(\w+) \+[\d.]+, total (\d+(?:\.\d)?)/g)].map((m) => `${m[1]} ${m[2]}`).join()
    await p.enter([1, -5, 12])
    await sleep(900)
    await p.host.advance()
    await sleep(3600)
    const first = await totals()
    const g = p.host.last?.game
    const press = { game: g?.id, played: g?.round?.played }
    const replies = await Promise.all([1, 2, 3].map(() => p.host.send(C2S.next, press)))
    await sleep(700)
    const again = await p.host.send(C2S.next, press)
    check(
      replies.filter((r) => r?.ok).length >= 1 &&
        p.host.last?.phase === 'round-open' &&
        p.host.last.game?.round?.number === 2 &&
        (await live(page)).startsWith('Round 2 of 2'),
      'Next pressed several times for one round moves on exactly once',
      `${JSON.stringify(replies)} ${JSON.stringify(again)} ${await live(page)}`,
    )
    await p.enter([1, -5, 12])
    await sleep(900)
    await p.host.advance()
    await sleep(8000)
    const second = await totals()
    check(first === 'Anna 2,Bo 1,Cid 0' && second === 'Anna 4,Bo 2,Cid 0', 'the totals grow with the rounds', `${first} / ${second}`)
    check(
      p.host.last?.phase === 'revealed' && beatOf(await live(page)) === 'verdict',
      'the last round is held: no final scores before the organizer asks',
      await live(page),
    )
    await p.host.advance()
    await p.host.until((s) => s.phase === 'finished', 5000)
    await sleep(2600)
    check(/Anna wins\. Cid wears the cap\./.test(await live(page)), 'the cap comes with the final scores only', await live(page))
    await p.host.playAgain()
    await p.host.until((s) => s.phase === 'round-open', 5000)
    await sleep(600)
    await p.enter([12, 1, -5])
    await sleep(900)
    await page.evaluate(WATCH)
    await p.host.advance()
    await sleep(3700)
    const order = [...new Set((await said(page)).map(([, w]) => beatOf(w)))].join()
    check(order === 'cuts,best,names,comparison,verdict', 'the first reveal of a second match plays from its first beat', order)
    const reset = await totals()
    check(reset === 'Bo 2,Cid 1,Anna 0', 'and its table starts from zero', reset)
    p.close()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

async function rooms(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  try {
    for (const organizer of [false, true]) {
      const created = await createRoom(server.url, ORGANIZER, 'rehearsal', { preset: 'party', playlist: ['half-baked'], names: true })
      const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
      if (organizer) await host.send(C2S.playToo, { name: 'Organizer' })
      await host.send(C2S.addBots, { count: organizer ? 7 : 8 })
      const page = await tv(server, created.room)
      pages.push(page)
      await waitLook(page, 'painted')
      await host.start()
      const open = await host.until((s) => s.phase === 'round-open', 5000)
      if (organizer) await host.cut(bestCut(generateCake(open.game?.round?.seed as number)).cut)
      await host.until((s) => s.phase === 'round-closed', 20_000)
      await sleep(900)
      await host.advance()
      const shown = await host.until((s) => s.phase === 'revealed', 5000)
      const rows = shown.game?.points?.reveal?.rows ?? []
      await sleep(4300)
      const words = await live(page)
      check(
        rows.length === 8 && rows.every((r) => words.includes(`${r.label} ${r.place === null ? 'no entry' : `+${r.points}`}`)),
        organizer
          ? 'a playing organizer with seven server-run bots: all eight with their official points'
          : 'eight server-run bots: all eight with their official points',
        words,
      )
      if (organizer)
        check(
          rows.some((r) => r.label === 'Organizer' && r.place === 1),
          'and the organizer is ranked like any other player',
          words,
        )
      await page.screenshot(`.verify/party-tv-${organizer ? 'organizer' : 'bots'}.png`)
      host.socket.disconnect()
    }
    // What the phone and the controls say, with an organizer who plays.
    const p = await party(server, ['half-baked', 'half-baked', 'half-baked'], ['Anna', 'Bo'])
    const phone = (await launch({ width: 360, height: 640, dpr: 2, mobile: true })) as Page
    pages.push(phone)
    await phone.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('duncederby-device', '${p.viewers[0]?.token}') } catch {}`,
    })
    await phone.goto(`${server.url}/${p.room}`)
    const controls = (await launch({ width: 1280, height: 900 })) as Page
    pages.push(controls)
    await controls.goto(`${server.url}/control/${p.room}#k=${p.secret}`)
    const counts = (): Promise<string> => controls.evaluate('document.getElementById("counts").textContent')
    await sleep(600)
    const alone = await counts()
    await p.host.send(C2S.playToo, { name: 'Organizer' })
    await sleep(500)
    const lobby = await counts()
    await p.host.start()
    await p.host.until((s) => s.phase === 'round-open', 5000)
    await sleep(700)
    const playing = await counts()
    const intro = await live(phone)
    await sleep(1800)
    const aiming = await live(phone)
    check(
      alone === 'Connected: 2 players.' &&
        lobby === 'Connected: 2 other players.' &&
        playing === 'Connected: 2 other players. This game: 3 players, you included.',
      'the controls count players, and name the organizer who plays',
      [alone, lobby, playing].join(' / '),
    )
    check(
      intro.includes('Round 1 of 3') && aiming.includes('Round 1 of 3') && !/advance/.test(intro + aiming),
      'the phone says "Round 1 of 3"',
      `${intro} / ${aiming}`,
    )
    const seed = p.host.last?.game?.round?.seed as number
    const played = p.host.last?.game?.round?.played as number
    const best = bestCut(generateCake(seed)).cut
    // The phone took over Anna's seat: her socket here is gone, so Bo and the organizer cut and Anna's clock runs out.
    await sendCut(p.viewers[1] as ViewerClient, played, best + 3)
    await p.host.cut(best - 6)
    await p.host.until((s) => s.phase === 'round-closed', 30_000)
    await sleep(900)
    await p.host.advance()
    await sleep(900)
    const missed = await live(phone)
    check(/No entry/.test(missed) && !/px/i.test(missed), 'a phone without a cut says so, without a made-up split', missed)
    // Bo's own phone, opened on the released round: the same formatter as the TV.
    await phone.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('duncederby-device', '${p.viewers[1]?.token}') } catch {}`,
    })
    await phone.goto(`${server.url}/${p.room}`)
    await sleep(700)
    const cutter = await live(phone)
    check(/You: \d+\.\d+% \/ \d+\.\d+%/.test(cutter) && !/px|off by/i.test(cutter), 'a phone with a cut shows its split in percent', cutter)
    p.close()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

async function weight(): Promise<void> {
  const server = await serve()
  const pages: Page[] = []
  const watch = async (o: object, path: string) => {
    const page = (await launch(o)) as Page
    pages.push(page)
    const size = new Map<string, { url: string; bytes: number }>()
    await page.send('Network.setCacheDisabled', { cacheDisabled: true })
    page.on('Network.requestWillBeSent', (e: never) => {
      const r = e as { requestId: string; request: { url: string } }
      size.set(r.requestId, { url: r.request.url.replace(server.url, ''), bytes: 0 })
    })
    page.on('Network.loadingFinished', (e: never) => {
      const r = e as { requestId: string; encodedDataLength: number }
      const s = size.get(r.requestId)
      if (s) s.bytes = r.encodedDataLength
    })
    await page.goto(`${server.url}${path}`)
    const total = () => {
      const all = [...size.values()].filter((s) => !s.url.startsWith('/socket.io/'))
      const sum = (list: typeof all): number => list.reduce((n, s) => n + s.bytes, 0)
      return {
        bytes: sum(all),
        count: all.length,
        art: sum(all.filter((s) => /\.webp$/.test(s.url))),
        code: sum(all.filter((s) => /\/(party-studio|painted|studio|art)-[^/]*\.js$/.test(s.url))),
      }
    }
    return { page, total }
  }
  try {
    const p = await party(server, ['half-baked', 'half-baked'], ['Anna', 'Bo', 'Cid', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal'])
    const surfacesToWeigh = {
      'Party TV, painted': await watch({ width: 1920, height: 1080 }, `/stage/${p.room}`),
      'Party TV, ?look=pixel': await watch({ width: 1920, height: 1080 }, `/stage/${p.room}?look=pixel`),
      'player phone': await watch({ width: 360, height: 640, dpr: 2, mobile: true }, `/${p.room}`),
      controls: await watch({ width: 1280, height: 900 }, `/control/${p.room}#k=${p.secret}`),
    }
    await sleep(1500)
    const agent = await surfacesToWeigh['Party TV, painted'].page.evaluate('navigator.userAgent')
    await p.host.start()
    await sleep(800)
    await p.enter([0, 2, 2, -4, 6, -9, 13, -20])
    await sleep(900)
    await p.host.advance()
    await sleep(7500)
    const settled = Object.fromEntries(Object.entries(surfacesToWeigh).map(([k, v]) => [k, v.total()]))
    await p.host.advance()
    await sleep(800)
    await p.enter([0, 2, 2, -4, 6, -9, 13, -20])
    await sleep(900)
    await p.host.advance()
    await sleep(1500)
    await p.host.advance()
    await sleep(3000)
    console.log(`INFO  ${/(Edg|Chrome)\/[\d.]+/.exec(agent.split(' ').reverse().join(' '))?.[0] ?? agent}, WebP, cache off, transfer sizes with headers`)
    for (const [name, v] of Object.entries(surfacesToWeigh)) {
      const s = settled[name] as ReturnType<typeof v.total>
      console.log(
        `INFO  ${name}: ${s.bytes} bytes in ${s.count} requests to the first settled result (painted art ${s.art}, painted code ${s.code}); ${v.total().bytes - s.bytes} more to the match end`,
      )
    }
    const main = settled['Party TV, painted'] as { bytes: number }
    check(main.bytes <= 1_500_000, `the painted TV stays under the ceiling of 1,500,000 bytes (${main.bytes})`)
    check(main.bytes <= 900_000, `the painted TV meets the target of 900,000 bytes (${main.bytes})`)
    p.close()
  } finally {
    for (const page of pages) await page.close()
    await server.close()
  }
}

const parts: Record<string, () => Promise<void>> = { surfaces, fallback, reveal, reload, match, rooms, weight }
for (const [name, part] of Object.entries(parts)) {
  if (only && !only.includes(name)) continue
  console.log(`--- ${name}`)
  await part()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
