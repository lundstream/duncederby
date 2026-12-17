/**
 * Hold My Chalk against the production build, as dev runs it: the built client and `server/src/main.ts` in
 * a process of this script's own (APP_ENV=dev, a fresh data folder, a random organizer token that is never
 * printed), and two whole parties over real sockets:
 *
 *   npm run build && npm run verify:hold-my-chalk
 *
 * 1. Three rounds with eight server-run test bots and an organizer who does not play.
 * 2. Three rounds with a playing organizer (who presses over the socket, as the phone would) and seven bots.
 *
 * Every round must close with every entry in, reveal with a place for everyone, and the match must end with
 * standings for everyone. The server process is stopped by its own process id at the end.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateDesk } from '../games/hold-my-chalk/desk.ts'
import type { StopView } from '../games/hold-my-chalk/view.ts'
import { C2S, type ControlSnapshot } from '../shared/src/protocol.ts'
import { createRoom, openHost, sleep } from './lib/clients.ts'

const GAME = 'hold-my-chalk'
let failed = 0
let total = 0
function check(ok: boolean, name: string, detail: unknown = ''): void {
  total++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== '' ? ` (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
}

const port = await new Promise<number>((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const p = (s.address() as { port: number }).port
    s.close(() => resolve(p))
  })
})
const data = mkdtempSync(join(tmpdir(), 'dd-chalk-verify-'))
const token = randomBytes(24).toString('base64url')
const server = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'server/src/main.ts'], {
  env: { ...process.env, APP_ENV: 'dev', PORT: String(port), HOST: '127.0.0.1', LOG_DIR: data, ORGANIZER_TOKEN: token, ADMIN_TOKEN: '', PUBLIC_URL: '' },
  stdio: 'ignore',
})
const url = `http://127.0.0.1:${port}`
const stop = (): void => {
  if (server.exitCode !== null || !server.pid) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
  else server.kill()
}

async function party(name: string, o: { bots: number; organizerPlays: boolean }): Promise<void> {
  const created = await createRoom(url, token, 'rehearsal', { preset: 'party', playlist: [GAME, GAME, GAME], names: true })
  const host = await openHost(url, created.room, { secret: created.secret, token: randomBytes(16).toString('hex') }, { transports: ['websocket'] })
  try {
    if (o.organizerPlays) await host.send(C2S.playToo, { name: 'Organizer' })
    await host.send(C2S.addBots, { count: o.bots })
    const players = o.bots + (o.organizerPlays ? 1 : 0)
    await host.until((s) => (s.names ?? []).length === players, 10_000)
    check((await host.start())?.ok === true, `${name}: the party starts with ${players} players`)
    for (let n = 1; n <= 3; n++) {
      const open: ControlSnapshot = await host.until((s) => s.phase === 'round-open' && s.game?.round?.number === n, 10_000)
      const round = open.game?.round
      if (!round) throw new Error('no round')
      const desk = generateDesk(round.seed)
      if (o.organizerPlays) {
        await sleep(1500)
        check((await host.submit({ elapsedMs: desk.edgeMs - 150 }))?.ok === true, `${name}, round ${n}: the organizer's press is taken`)
      }
      const closed = await host.until((s) => s.phase === 'round-closed', 20_000)
      check(
        closed.game?.round?.lockedCount === players,
        `${name}, round ${n}: every player stopped the chalk (${closed.game?.round?.lockedCount} of ${players})`,
      )
      await host.advance()
      const shown = await host.until((s) => s.phase === 'revealed', 5000)
      const rv = shown.game?.points?.reveal
      const rows = rv?.rows ?? []
      const stops = rows.map((r) => r.entry as StopView | null).filter((s): s is StopView => s !== null)
      check(rv?.counted === true && rows.length === players && rows.every((r) => r.place !== null), `${name}, round ${n}: counted, a place for everyone`)
      const on = stops.filter((s) => !s.fell)
      const closest = on.length ? Math.min(...on.map((s) => s.distanceMm)) : null
      console.log(
        `      desk ${desk.lengthMm} mm, roll ${(desk.edgeMs / 1000).toFixed(2)} s: ${on.length} on the desk${closest !== null ? ` (closest ${closest} mm)` : ''}, ${stops.length - on.length} over the edge`,
      )
      if (o.organizerPlays) {
        const org = rows.find((r) => r.label === 'Organizer')?.entry as StopView | undefined
        check(
          org?.elapsedMs === desk.edgeMs - 150 && org.fell === false,
          `${name}, round ${n}: the organizer's chalk is where that press put it (${org?.distanceMm} mm)`,
        )
      }
      await sleep(1100)
      await host.advance()
    }
    const end = await host.until((s) => s.phase === 'finished', 10_000)
    const pv = end.game?.points
    check(pv?.standings.length === players && pv.end !== null, `${name}: the match ends with standings for all ${players}`)
    console.log(`      winner ${pv?.end?.winners.join(', ')}; ${pv?.end?.cap ? `${pv.end.cap} wears the cap` : 'nobody wears the cap'}`)
  } finally {
    host.socket.disconnect()
  }
}

try {
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`${url}/health`).then(
      (r) => r.ok,
      () => false,
    )
    if (ok) break
    await sleep(100)
  }
  const health = (await (await fetch(`${url}/health`)).json()) as { environment?: string }
  check(health.environment === 'dev', 'the production build runs as dev in a process of its own')
  await party('Eight bots', { bots: 8, organizerPlays: false })
  await party('Organizer and seven bots', { bots: 7, organizerPlays: true })
} finally {
  stop()
  rmSync(data, { recursive: true, force: true })
}
console.log(`${total - failed} of ${total} passed`)
process.exit(failed || total === 0 ? 1 : 0)
