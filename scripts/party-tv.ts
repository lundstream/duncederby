/**
 * The Party TV for Half Baked, captured: an in-process server with seeded randomness serves the
 * built client, a Party room plays a fixed fixture over real sockets (synthetic names, fixed cuts,
 * or server-run bots), and one headless stage page per viewport is captured at every public phase.
 *
 *   npm run build
 *   node --experimental-strip-types --no-warnings scripts/party-tv.ts <label> [look=pixel] [fixture=eight|org7|small] [vp=1920x1080,1280x720] [dpr=1] [rounds=3] [motion=reduce] [client=<built client>]
 *
 * Words, not flags (PowerShell drops `--` before npm). Pictures and a report.json go to
 * .captures/party-tv/<label>/ (git-ignored). Every browser is this script's own and is closed by
 * its handle. The room is a Rehearsal room on a local server that exists only for this run.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bestCut, generateCake } from '../games/half-baked/cake.ts'
import { createGameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { C2S, type ControlSnapshot } from '../shared/src/protocol.ts'
import { createRoom, joinViewer, openHost, sendCut, sleep, type ViewerClient } from './lib/clients.ts'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './lib/cdp.mjs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a, i) => {
    const eq = a.indexOf('=')
    return eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : i === 0 ? ['label', a] : [a, 'yes']
  }),
) as Record<string, string>
const label = args.label ?? 'run'
const look = args.look ?? null
const fixture = args.fixture ?? 'eight'
const dpr = Number(args.dpr ?? 1)
const rounds = Number(args.rounds ?? 3)
const viewports = (args.vp ?? '1920x1080,1366x768,1280x720').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number)
  return { w: w as number, h: h as number, name: s }
})
const OUT = path.join('.captures', 'party-tv', label)
fs.mkdirSync(OUT, { recursive: true })

const ORGANIZER = 'party-tv-check-organizer-token'
/** `client=<folder>` serves another build, for a baseline of an earlier commit. */
const clientDir = args.client ? path.resolve(args.client) : fileURLToPath(new URL('../client/dist', import.meta.url))
const ws = { transports: ['websocket' as const] }

/** Synthetic names: eight long ones, one duplicate (shown as "Anastasia (2)"). */
const NAMES = ['Bartholomew', 'Wilhelmina', 'Maximiliano', 'Anastasia', 'Christopher', 'Anastasia', 'Gwendolyn', 'Fitzgerald']
/** Cuts per round as offsets from the best boundary; null makes no entry. */
const OFFSETS: Array<Array<number | null>> = [
  [0, 2, 2, -4, 6, -9, 13, -20],
  [0, 0, 3, -3, 7, -11, 16, null],
  [1, -1, 4, 4, -8, 10, -15, 25],
]

let seq = 4242
const server = await createGameServer(
  { ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, clientDir, organizerToken: ORGANIZER, maxRoomPlayers: 40 },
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

/** What this script uses of a page of scripts/lib/cdp.mjs. */
interface StagePage {
  goto(url: string): Promise<void>
  screenshot(file: string): Promise<void>
  close(): Promise<void>
  errors: string[]
  requests: string[]
}

interface Shot {
  file: string
  vp: string
  phase: string
  step: string
  ageMs: number | null
}
const shots: Shot[] = []
const report: Record<string, unknown> = { label, look, fixture, dpr, viewports: viewports.map((v) => v.name), rounds: [] as unknown[], shots }
const pages: Array<{ vp: (typeof viewports)[number]; page: StagePage }> = []
const sockets: Array<{ socket: { disconnect(): unknown } }> = []
let revealAt = 0

async function capture(step: string, phase: string): Promise<void> {
  for (const { vp, page } of pages) {
    const file = path.join(OUT, `${vp.name}-${step}.png`)
    const ageMs = phase === 'revealed' || phase === 'finished' ? Date.now() - revealAt : null
    await page.screenshot(file)
    shots.push({ file, vp: vp.name, phase, step, ageMs })
  }
}

try {
  const playlist = Array.from({ length: rounds }, () => 'half-baked')
  const created = await createRoom(server.url, ORGANIZER, 'rehearsal', { preset: 'party', playlist, names: true })
  const host = await openHost(server.url, created.room, { secret: created.secret, token: 'c'.repeat(32) }, ws)
  sockets.push(host)
  const stageUrl = `${server.url}/stage/${created.room}${look ? `?look=${look}` : ''}`
  for (const vp of viewports) {
    const page = await launch({ width: vp.w, height: vp.h, dpr, reducedMotion: args.motion === 'reduce' })
    pages.push({ vp, page })
    await page.goto(stageUrl)
  }

  const viewers: ViewerClient[] = []
  if (fixture === 'org7') {
    await host.send(C2S.playToo, { name: 'Organizer' })
    await host.send(C2S.addBots, { count: 7 })
    await host.until((s) => (s.names ?? []).length === 8, 5000)
  } else {
    const names = fixture === 'small' ? NAMES.slice(0, 3) : NAMES
    for (const [i, name] of names.entries()) {
      const v = await joinViewer(server.url, created.room, `${(i + 1).toString(16)}`.padStart(32, 'a'), ws)
      await v.send(C2S.name, { name })
      viewers.push(v)
    }
    sockets.push(...viewers)
    await host.until((s) => (s.names ?? []).length === names.length, 5000)
  }
  await sleep(1200)
  await capture('0-lobby', 'lobby')

  if (!(await host.start())?.ok) throw new Error('start refused')
  for (let n = 0; n < rounds; n++) {
    const open: ControlSnapshot = await host.until((s) => s.phase === 'round-open' && s.game?.round?.number === n + 1, 8000)
    const round = open.game?.round
    if (!round) throw new Error('no round')
    const cake = generateCake(round.seed)
    const best = bestCut(cake).cut
    const at = (off: number): number => Math.max(0, Math.min(cake.width, best + off))
    const offs = OFFSETS[n % OFFSETS.length] as Array<number | null>
    ;(report.rounds as unknown[]).push({ number: n + 1, seed: round.seed, width: cake.width, height: cake.height, area: cake.area, best, offsets: offs })
    await sleep(1500)
    await capture(`${n + 1}-a-open`, 'round-open')
    if (fixture === 'org7') {
      await host.cut(at(offs[0] ?? 0))
    } else {
      for (const [i, v] of viewers.slice(0, 3).entries()) if (offs[i] !== null) await sendCut(v, round.played, at(offs[i] as number))
      await sleep(700)
      await capture(`${n + 1}-b-open-locked`, 'round-open')
      for (const [i, v] of viewers.entries()) if (i >= 3 && offs[i] !== null && offs[i] !== undefined) await sendCut(v, round.played, at(offs[i] as number))
    }
    await host.until((s) => s.phase === 'round-closed', 20_000)
    await sleep(900)
    await capture(`${n + 1}-c-closed`, 'round-closed')
    await host.advance()
    await host.until((s) => s.phase === 'revealed', 5000)
    revealAt = Date.now()
    const times = n === 0 ? [300, 1200, 2100, 2700, 3300, 4600, 6800] : [6800]
    for (const t of times) {
      const wait = revealAt + t - Date.now()
      if (wait > 0) await sleep(wait)
      await capture(`${n + 1}-d-reveal-${String(t).padStart(4, '0')}`, 'revealed')
    }
    await host.advance()
  }
  await host.until((s) => s.phase === 'finished', 5000)
  revealAt = Date.now()
  await sleep(600)
  await capture('9-end-0600', 'finished')
  await sleep(2600)
  await capture('9-end-3200', 'finished')
  report.errors = pages.map(({ vp, page }) => ({ vp: vp.name, errors: page.errors }))
  report.requests = pages.map(({ vp, page }) => ({ vp: vp.name, requests: page.requests.map((u: string) => u.replace(server.url, '')) }))
} finally {
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  for (const s of sockets) s.socket.disconnect()
  for (const { page } of pages) await page.close()
  await server.close()
}
console.log(`${shots.length} pictures in ${OUT}`)
