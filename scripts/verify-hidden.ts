/**
 * Hidden information, the secondary check: the stage's pixels at fixed checkpoints, in two runs
 * that differ only in where the Host cuts.
 *
 *   npm run build && npm run verify:hidden
 *
 * Two in-process servers with the same seeded randomness (same room code, ids and cakes) serve the
 * built client. In each, four viewers and the Host cut over sockets while a headless stage page
 * (1280 x 720) watches. The stage canvas is hashed at four checkpoints: the open round right after
 * the Host's cut (the clock digits masked: the two runs do not share a clock), the closed round, the
 * closed round after a stage reload, and the closed round after a viewer reconnect. All four must be
 * the same in both runs; the reveal must differ. The primary check (every message the server sends)
 * is server/src/hidden-info.test.ts.
 *
 * Then the same question for the Party TV (lib/hidden-party.ts): Half Baked painted, Hold My Chalk painted and on
 * the pixel stage, compared as whole
 * screenshots with text, markup, accessibility tree and requests.
 */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bestCut, generateCake } from '../games/half-baked/cake.ts'
import { createGameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { createRoom, joinViewer, openHost, sendCut, sleep } from './lib/clients.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './lib/cdp.mjs'
import { partyHiddenCheck } from './lib/hidden-party.ts'

const ORGANIZER = 'hidden-check-organizer-token'
mkdirSync('.verify', { recursive: true })
const clientDir = fileURLToPath(new URL('../client/dist', import.meta.url))
const ws = { transports: ['websocket' as const] }

/** FNV-1a over the stage canvas pixels, skipping the clock box (top right, in virtual pixels). */
const HASH = (maskClock: boolean): string => `(() => {
  const c = document.querySelector('canvas')
  const k = c.width / 320
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
  let h = 2166136261
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (${maskClock} && x >= 260 * k && y < 40 * k) continue
      const i = (y * c.width + x) * 4
      h = Math.imul(h ^ d[i], 16777619) ^ d[i + 1]
      h = Math.imul(h ^ d[i + 2], 16777619)
    }
  }
  return (h >>> 0).toString(16) + ':' + c.width + 'x' + c.height
})()`

async function run(hostPick: 'best' | 'worst'): Promise<Record<string, string>> {
  let seq = 777
  const server = await createGameServer(
    { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: null, clientDir, organizerToken: ORGANIZER, maxRoomPlayers: 20 },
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
  const page = await launch({ width: 1280, height: 720, reducedMotion: true })
  const sockets: Array<{ socket: { disconnect(): unknown } }> = []
  const shots: Record<string, string> = {}
  try {
    const created = await createRoom(server.url, ORGANIZER, 'measured')
    const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
    sockets.push(host)
    await page.goto(`${server.url}/stage/${created.room}`)
    const viewers = []
    for (let i = 1; i <= 4; i++) viewers.push(await joinViewer(server.url, created.room, `${i}`.repeat(32), ws))
    sockets.push(...viewers)
    await host.until((s) => s.viewersJoined === 4, 5000)
    await host.start()
    const open = await host.until((s) => s.phase === 'round-open', 5000)
    const round = open.game?.round
    if (!round) throw new Error('no round')
    const cake = generateCake(round.seed)
    const best = bestCut(cake).cut
    const away = (k: number): number => (best + k <= cake.width ? best + k : best - k)
    // Three viewers cut, then the Host; the fourth viewer's cut comes after the first checkpoint, so
    // the round is still open for it.
    for (const [i, v] of viewers.slice(0, 3).entries()) await sendCut(v, round.played, away(1 + 2 * i))
    await sleep(300)
    await host.cut(hostPick === 'best' ? best : away(30))
    await page.waitFor('document.getElementById("live").textContent.includes("Host: cut locked")', 5000)
    await sleep(300)
    shots.open = await page.evaluate(HASH(true))
    await page.screenshot(`.verify/hidden-${hostPick}-1-open.png`)
    if (viewers[3]) await sendCut(viewers[3], round.played, away(7))
    await host.until((s) => s.phase === 'round-closed', 5000)
    await page.waitFor('document.getElementById("live").textContent.includes("Cuts are in")', 5000)
    await sleep(300)
    shots.closed = await page.evaluate(HASH(false))
    await page.screenshot(`.verify/hidden-${hostPick}-2-closed.png`)
    await page.goto(`${server.url}/stage/${created.room}`)
    await page.waitFor('document.getElementById("live").textContent.includes("Cuts are in")', 5000)
    await sleep(300)
    shots.reloaded = await page.evaluate(HASH(false))
    viewers[0]?.socket.disconnect()
    await sleep(300)
    const back = await joinViewer(server.url, created.room, '1'.repeat(32), ws)
    sockets.push(back)
    await sleep(500)
    shots.reconnected = await page.evaluate(HASH(false))
    await page.screenshot(`.verify/hidden-${hostPick}-3-after-reconnect.png`)
    await sleep(900)
    await host.advance()
    await page.waitFor('document.getElementById("live").textContent.includes("advance")', 5000)
    await sleep(400)
    shots.revealed = await page.evaluate(HASH(false))
    await page.screenshot(`.verify/hidden-${hostPick}-4-revealed.png`)
    return shots
  } finally {
    for (const s of sockets) s.socket.disconnect()
    await page.close()
    await server.close()
  }
}

const a = await run('best')
const b = await run('worst')
let failed = 0
for (const key of ['open', 'closed', 'reloaded', 'reconnected']) {
  const same = a[key] === b[key]
  if (!same) failed++
  console.log(`${same ? 'PASS' : 'FAIL'}  stage render before the reveal, ${key}: the same whatever the Host cut (${a[key]} / ${b[key]})`)
}
const differs = a.revealed !== b.revealed
if (!differs) failed++
console.log(`${differs ? 'PASS' : 'FAIL'}  the reveal differs (the comparison can see a difference): ${a.revealed} / ${b.revealed}`)
// Half Baked on the painted TV, then Hold My Chalk on the painted TV and on the pixel stage (its fallback).
const runs = [
  { game: 'half-baked', look: 'painted' },
  { game: 'hold-my-chalk', look: 'painted' },
  { game: 'hold-my-chalk', look: 'pixel' },
] as const
const results = []
for (const o of runs) results.push(...(await partyHiddenCheck(clientDir, o)))
for (const r of results) {
  if (!r.ok) failed++
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`)
}
process.exit(failed ? 1 : 0)
