/**
 * The painted Party TV in real browsers, against the production build:
 *
 *   npm run build && npm run verify:party-tv [only=weight,fallback]
 *
 * In-process servers with seeded randomness serve client/dist; rooms are played over real sockets with
 * synthetic names. Parts:
 * - surfaces: which pages ask for painted files (the Party TV of a game that opts in) and which
 *   never do (phone, controls with their stage copy, solo, Stream, Try, another game, ?look=pixel);
 * - fallback: blocked art, slow art, a reload, a mixed playlist in both directions, a late load
 *   after the game changed;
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

async function serve(): Promise<GameServer> {
  let seq = 31337
  return createGameServer(
    { ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, clientDir, organizerToken: ORGANIZER, adminToken: ADMIN, maxRoomPlayers: 40 },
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
      check(
        seen.every((s) => s.startsWith('pixel:')),
        'one blocked picture: the whole match stays on the pixel stage',
        seen.join(' | '),
      )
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

const parts: Record<string, () => Promise<void>> = { surfaces, fallback, weight }
for (const [name, part] of Object.entries(parts)) {
  if (only && !only.includes(name)) continue
  console.log(`--- ${name}`)
  await part()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
