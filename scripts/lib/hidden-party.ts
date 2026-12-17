/**
 * Hidden information on the painted Party TV, in a real browser against the production build: two
 * runs with the same seed, roster, names, timing and lock history in which the organizer and the
 * players cut elsewhere. Before the release everything that reaches the TV must be the same: the
 * whole composited screenshot, the visible text, the markup with its classes, the accessibility tree and
 * the requests. After the release the results must differ, or the comparison proves nothing.
 *
 * Only the clock's digits are masked, and the mask is proven in each run: two screenshots of the
 * same open round taken at different seconds may differ inside it and nowhere else.
 */
import fs from 'node:fs'
import { PNG } from 'pngjs'
import { facts as halfBaked } from '../../games/half-baked/game.ts'
import { bestCut, generateCake } from '../../games/half-baked/cake.ts'
import { facts as holdMyChalk } from '../../games/hold-my-chalk/game.ts'
import { showsCountdown } from '../../shared/src/game/contract.ts'
import { createGameServer } from '../../server/src/app.ts'
import { DEFAULTS } from '../../server/src/config.ts'
import { C2S } from '../../shared/src/protocol.ts'
import { createRoom, joinViewer, openHost, sendCut, sleep, type ViewerClient } from './clients.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './cdp.mjs'

const ORGANIZER = 'hidden-check-organizer-token'
const W = 1920
const H = 1080
/** The clock's digits on the board at 1920 x 1080. */
const CLOCK = { x: 1120, y: 196, w: 290, h: 208 }
/** The pixel stage's seconds, top right, at six device pixels per virtual pixel. */
const PIXEL_CLOCK = { x: 1700, y: 0, w: 220, h: 196 }
const clockOf = (look: 'painted' | 'pixel'): typeof CLOCK => (look === 'pixel' ? PIXEL_CLOCK : CLOCK)

interface Seen {
  png: PNG
  text: string
  markup: string
  tree: string
  requests: string
  look: string
}

export interface Result {
  ok: boolean
  name: string
}

/** Pixels that differ between two screenshots, outside `mask` when given. */
function differing(a: PNG, b: PNG, mask: typeof CLOCK | null): number {
  if (a.width !== b.width || a.height !== b.height) return Number.POSITIVE_INFINITY
  let n = 0
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (mask && x >= mask.x && x < mask.x + mask.w && y >= mask.y && y < mask.y + mask.h) continue
      const i = (y * a.width + x) * 4
      if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++
    }
  }
  return n
}

/** Distinct colors: the painting has thousands, the pixel stage at most 16. */
function colors(p: PNG): number {
  const set = new Set<number>()
  for (let i = 0; i < p.data.length; i += 4) set.add(((p.data[i] as number) << 16) | ((p.data[i + 1] as number) << 8) | (p.data[i + 2] as number))
  return set.size
}

/** The game a run plays and the look the TV is asked for. */
export interface HiddenRun {
  game: 'half-baked' | 'hold-my-chalk'
  look: 'painted' | 'pixel'
}

async function run(
  which: 'a' | 'b',
  clientDir: string,
  o: HiddenRun = { game: 'half-baked', look: 'painted' },
): Promise<{ seen: Record<string, Seen>; results: Result[] }> {
  const ws = { transports: ['websocket' as const] }
  let seq = 991
  const server = await createGameServer(
    {
      ...DEFAULTS,
      appEnv: 'dev',
      port: 0,
      host: '127.0.0.1',
      logDir: null,
      clientDir,
      organizerToken: ORGANIZER,
      maxRoomPlayers: 20,
      publicUrl: 'https://play.example.com',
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
  const page = await launch({ width: W, height: H })
  const sockets: Array<{ socket: { disconnect(): unknown } }> = []
  const seen: Record<string, Seen> = {}
  const results: Result[] = []
  const look = async (step: string): Promise<Seen> => {
    const file = `.verify/hidden-party-${o.game}-${o.look}-${which}-${step}.png`
    await page.screenshot(file)
    const tree = (await page.send('Accessibility.getFullAXTree')) as { nodes: Array<{ ignored: boolean; role?: { value: string }; name?: { value: string } }> }
    const clockless = (s: string): string => s.replaceAll(server.url, '').replace(/\d+ s left/g, 'N s left')
    const s: Seen = {
      png: PNG.sync.read(fs.readFileSync(file)),
      text: clockless(await page.evaluate('document.body.innerText')),
      markup: clockless(await page.evaluate('document.documentElement.outerHTML')),
      tree: clockless(JSON.stringify(tree.nodes.filter((n) => !n.ignored).map((n) => [n.role?.value, n.name?.value]))),
      // The socket's own messages carry session ids and timestamps; every other request is compared by name.
      requests: (page.requests as string[])
        .map((u) => u.replace(server.url, ''))
        .filter((u) => !u.startsWith('/socket.io/'))
        .sort()
        .join('\n'),
      look: await page.evaluate('document.getElementById("stage").dataset.look ?? ""'),
    }
    seen[step] = s
    return s
  }
  const live = (words: string): Promise<void> => page.waitFor(`document.getElementById("live").textContent.includes(${JSON.stringify(words)})`, 8000)
  const painted = (): Promise<void> => page.waitFor(`document.getElementById("stage").dataset.look === ${JSON.stringify(o.look)}`, 8000)
  try {
    await page.send('Accessibility.enable')
    const created = await createRoom(server.url, ORGANIZER, 'measured', { preset: 'party', playlist: [o.game, o.game], names: true })
    const stageUrl = `${server.url}/stage/${created.room}${o.look === 'pixel' ? '?look=pixel' : ''}`
    const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
    sockets.push(host)
    await host.send(C2S.playToo, { name: 'Organizer' })
    const viewers: ViewerClient[] = []
    for (const [i, name] of ['Anna', 'Bo', 'Cid'].entries()) {
      const v = await joinViewer(server.url, created.room, `${i + 1}`.repeat(32), ws)
      await v.send(C2S.name, { name })
      viewers.push(v)
    }
    sockets.push(...viewers)
    const before = new Set(server.io.sockets.sockets.keys())
    await page.goto(stageUrl)
    await painted()
    await host.start()
    const open = await host.until((s) => s.phase === 'round-open', 5000)
    const round = open.game?.round
    if (!round) throw new Error('no round')
    // The same people lock in the same order at the same moments; only where they cut, or when they pressed, differs.
    const chalk = o.game === 'hold-my-chalk'
    const cake = chalk ? null : generateCake(round.seed)
    const best = cake ? bestCut(cake).cut : 0
    const at = (off: number): number => (cake ? Math.max(0, Math.min(cake.width, best + off)) : off)
    const [org, anna, bo, cid] = (
      chalk ? (which === 'a' ? [3000, 6100, 4500, 9200] : [7400, 1800, 8800, 5200]) : which === 'a' ? [0, 4, -6, 11] : [30, -25, 0, -40]
    ) as [number, number, number, number]
    const lock = (v: ViewerClient, n: number) =>
      chalk ? v.send(C2S.submit, { played: round.played, submission: { elapsedMs: n } }) : sendCut(v, round.played, at(n))

    await lock(viewers[0] as ViewerClient, anna)
    if (chalk) await host.submit({ elapsedMs: org })
    else await host.cut(at(org))
    await live(chalk ? '2 of 4 stopped' : '2 of 4 cut')
    await sleep(300)
    const first = await look('1-open-after-locks')
    await sleep(1600)
    const later = await look('1-open-later')
    // A game that shows its countdown: only its digits change. One that hides it: nothing changes at all.
    const ticking = showsCountdown(o.game === 'hold-my-chalk' ? holdMyChalk : halfBaked)
    results.push({
      ok: ticking
        ? differing(first.png, later.png, clockOf(o.look)) === 0 && differing(first.png, later.png, null) > 0
        : differing(first.png, later.png, null) === 0 && !/\d+ s left/.test(first.text + later.text),
      name: ticking
        ? `run ${which}: between two moments of the open round only the clock's digits change`
        : `run ${which}: no countdown on the TV, nothing changes between two moments of the open round`,
    })
    results.push({
      ok: first.look === o.look && (o.look === 'painted' ? colors(first.png) > 10_000 : colors(first.png) < 200),
      name: `run ${which}: the ${o.look} picture is what is compared (${colors(first.png)} colors)`,
    })

    await lock(viewers[1] as ViewerClient, bo)
    await lock(viewers[2] as ViewerClient, cid)
    await host.until((s) => s.phase === 'round-closed', 5000)
    await live('Closed')
    await sleep(300)
    await look('2-closed')

    // The TV loses its connection and gets it back (the page stays).
    for (const [id, s] of server.io.sockets.sockets) if (!before.has(id)) s.conn.close()
    await sleep(1500)
    await live('Closed')
    await look('3-closed-after-stage-reconnect')

    // The TV is loaded again: pixels first, then the painting, because the round is closed.
    await page.goto(stageUrl)
    await live('Closed')
    await painted()
    await sleep(300)
    await look('4-closed-after-stage-reload')

    viewers[0]?.socket.disconnect()
    await sleep(300)
    sockets.push(await joinViewer(server.url, created.room, '1'.repeat(32), ws))
    await sleep(500)
    await look('5-closed-after-player-reconnect')

    await sleep(500)
    await host.advance()
    await host.until((s) => s.phase === 'revealed', 5000)
    // Past every beat: a roll on the desk plays first.
    await sleep(chalk ? 14_500 : 5500)
    await look('6-revealed')
    return { seen, results }
  } finally {
    for (const s of sockets) s.socket.disconnect()
    await page.close()
    await server.close()
  }
}

export async function partyHiddenCheck(clientDir: string, o: HiddenRun = { game: 'half-baked', look: 'painted' }): Promise<Result[]> {
  const a = await run('a', clientDir, o)
  const b = await run('b', clientDir, o)
  const what = o.game === 'half-baked' && o.look === 'painted' ? '' : ` (${o.game}, ${o.look})`
  const whatever = o.game === 'hold-my-chalk' ? 'whatever anyone pressed' : 'whatever anyone cut'
  const out = [...a.results, ...b.results]
  for (const step of ['1-open-after-locks', '2-closed', '3-closed-after-stage-reconnect', '4-closed-after-stage-reload', '5-closed-after-player-reconnect']) {
    const x = a.seen[step] as Seen
    const y = b.seen[step] as Seen
    const pixels = differing(x.png, y.png, step.startsWith('1') ? clockOf(o.look) : null)
    const same = {
      screenshot: pixels === 0,
      text: x.text === y.text,
      markup: x.markup === y.markup,
      'accessibility tree': x.tree === y.tree,
      requests: x.requests === y.requests,
    }
    if (!same.markup) {
      const i = [...x.markup].findIndex((c, k) => c !== y.markup[k])
      console.log(`markup differs at ${i}: "${x.markup.slice(Math.max(0, i - 60), i + 40)}" / "${y.markup.slice(Math.max(0, i - 60), i + 40)}"`)
    }
    const wrong = Object.entries(same).flatMap(([k, ok]) => (ok ? [] : [k]))
    out.push({
      ok: wrong.length === 0 && x.look === o.look && y.look === o.look,
      name: `Party TV${what}, ${step.slice(2).replaceAll('-', ' ')}: screenshot, text, markup, accessibility tree and requests are the same ${whatever}${wrong.length ? ` (differs: ${wrong.join(', ')}; ${pixels} pixels)` : ''}`,
    })
  }
  const x = a.seen['6-revealed'] as Seen
  const y = b.seen['6-revealed'] as Seen
  out.push({
    ok: differing(x.png, y.png, null) > (o.look === 'pixel' ? 300 : 5000) && x.text !== y.text,
    name: `Party TV${what}, revealed: the results differ (${differing(x.png, y.png, null)} pixels), so the comparison can see a difference`,
  })
  out.push({ ok: x.requests === y.requests, name: `Party TV${what}, revealed: still the same requests, so no file depends on a result` })
  return out
}
