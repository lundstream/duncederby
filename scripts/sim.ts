/**
 * Simulation: one complete game (and optionally a rematch) against a real server over real
 * sockets, with a simulated Host and N simulated viewers.
 *
 *   npm run sim -- 50
 *   npm run sim -- 1000 --round-ms 4000
 *   npm run sim -- 8 --scenario one-confirms      (also three-confirm, nobody-confirms)
 *   npm run sim -- 12 --rematch --seed 7
 *
 * Viewers have a random cut skill; some miss rounds; some disconnect after their cut is confirmed
 * (and come back later with the same device token), some disconnect before cutting. The script
 * prints the round table and the final result, and checks what it can against the rules: every
 * logged score equals the pixel count of the cake, only confirmed cuts advance, places are
 * min(planned, remaining), and confirmed cuts of disconnected viewers still count.
 */
import { pathToFileURL } from 'node:url'
import { bestCut, generateCake, splitAt } from '../shared/src/half-baked/cake.ts'
import { judgeCut } from '../shared/src/half-baked/scoring.ts'
import { createRng, type Rng } from '../shared/src/profile/rng.ts'
import { C2S, type FinalView, type RevealView, type Reply, S2C, type Snapshot } from '../shared/src/protocol.ts'
import { createGameServer } from '../server/src/app.ts'
import { DEFAULTS } from '../server/src/config.ts'
import { io as connect, type Socket } from 'socket.io-client'
import { type GameStats, summarizeGames } from '../shared/src/stats.ts'

export type Scenario = 'random' | 'one-confirms' | 'three-confirm' | 'nobody-confirms'

export interface SimOptions {
  n: number
  seed?: number
  roundMs?: number
  scenario?: Scenario
  rematch?: boolean
  quiet?: boolean
}

export interface SimRound {
  game: number
  kind: 'qualifying' | 'final'
  number: number
  replay: boolean
  players: number
  cuts: number
  missed: number
  places: number
  advancing: number
  eliminated: number
  tie: string
  host: string
  saved: boolean
}

export interface SimResult {
  rounds: SimRound[]
  finals: FinalView[]
  stats: GameStats[]
  problems: string[]
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Client {
  socket: Socket
  token: string
  last: Snapshot | null
  until(pred: (s: Snapshot) => boolean, ms: number): Promise<Snapshot>
  send<T = unknown>(event: string, payload?: unknown): Promise<Reply<T> | null>
}

function tokenFrom(rng: Rng): string {
  let t = ''
  for (let i = 0; i < 4; i++) t += rng.uint32().toString(16).padStart(8, '0')
  return t
}

async function openClient(url: string, token: string): Promise<Client> {
  const socket = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false })
  const waiters = new Set<{ pred: (s: Snapshot) => boolean; resolve: (s: Snapshot) => void }>()
  const c: Client = {
    socket,
    token,
    last: null,
    until(pred, ms) {
      if (c.last && pred(c.last)) return Promise.resolve(c.last)
      return new Promise((resolve, reject) => {
        const w = {
          pred,
          resolve: (s: Snapshot) => {
            clearTimeout(timer)
            waiters.delete(w)
            resolve(s)
          },
        }
        const timer = setTimeout(() => {
          waiters.delete(w)
          reject(new Error(`timed out after ${ms} ms (phase ${c.last?.phase})`))
        }, ms)
        waiters.add(w)
      })
    },
    async send(event, payload) {
      if (!socket.connected) return null
      return (await socket
        .timeout(5000)
        .emitWithAck(event, payload)
        .catch(() => null)) as Reply | null
    },
  }
  socket.on(S2C.state, (s: Snapshot) => {
    c.last = s
    for (const w of [...waiters]) if (w.pred(s)) w.resolve(s)
  })
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('connect_error', reject)
  })
  return c
}

/** A normally distributed number (Box-Muller) from the seeded generator. */
function gauss(rng: Rng): number {
  const u = Math.max(1e-9, rng.next())
  const v = rng.next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

interface Viewer {
  index: number
  client: Client
  /** Standard deviation of the aim, in columns. */
  skill: number
  missRate: number
  /** Disconnects after a confirmed cut (and returns), or before cutting. */
  dropAfterCut: number
  dropBeforeCut: number
  away: boolean
  /** Leaves for good once eliminated (closes the tab to watch the stream). */
  leavesWhenOut: boolean
  gone: boolean
}

export async function runSimulation(options: SimOptions): Promise<SimResult> {
  const n = options.n
  const scenario = options.scenario ?? 'random'
  const roundMs = options.roundMs ?? 3000
  const rng = createRng(options.seed ?? 1)
  const log = (line: string): void => {
    if (!options.quiet) console.log(line)
  }
  const problems: string[] = []
  const server = await createGameServer({ ...DEFAULTS, port: 0, host: '127.0.0.1', logDir: null, roundMs, maxRoomPlayers: n + 1 }, { quiet: true })
  const rounds: SimRound[] = []
  const finals: FinalView[] = []
  const viewers: Viewer[] = []
  try {
    const host = await openClient(server.url, tokenFrom(rng))
    const hello = await host.send<{ room: string }>(C2S.hello, { token: host.token, role: 'host' })
    if (!hello?.ok) throw new Error(`host hello failed: ${hello && !hello.ok ? hello.error : 'no reply'}`)
    const room = hello.room

    // Viewers join in batches.
    for (let start = 0; start < n; start += 100) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(100, n - start) }, async (_, k) => {
          const index = start + k
          const client = await openClient(server.url, tokenFrom(rng))
          const r = await client.send(C2S.hello, { token: client.token, role: 'viewer', room })
          if (!r?.ok) throw new Error(`viewer ${index} could not join`)
          const random = scenario === 'random'
          return {
            index,
            client,
            skill: 1 + rng.next() * 18,
            missRate: random ? rng.next() * 0.25 : 0,
            dropAfterCut: random ? (rng.next() < 0.15 ? 0.5 : 0) : 0,
            dropBeforeCut: random ? (rng.next() < 0.1 ? 0.4 : 0) : 0,
            away: false,
            leavesWhenOut: random && rng.next() < 0.25,
            gone: false,
          } satisfies Viewer
        }),
      )
      viewers.push(...batch)
    }
    await host.until((s) => s.viewersJoined === n, 20_000)
    log(`Room ${room}: ${n} viewers joined.`)

    const games = options.rematch ? 2 : 1
    for (let game = 1; game <= games; game++) {
      const started = await host.send(game === 1 ? C2S.start : C2S.playAgain)
      if (!started?.ok) throw new Error(`could not start game ${game}: ${started && !started.ok ? started.error : 'no reply'}`)
      let roundIndex = 0
      for (;;) {
        if (roundIndex > 12) throw new Error('more than 12 rounds in one game')
        const snap = await host.until((s) => s.phase === 'round-open' || s.phase === 'final-open', 20_000)
        const round = snap.game?.round
        if (!round) throw new Error('no round')
        const cake = generateCake(round.cakeSeed)
        const best = bestCut(cake).cut
        const aim = (skill: number): number => Math.max(0, Math.min(cake.width, best + Math.round(gauss(rng) * skill)))
        const confirmedDrops: Viewer[] = []
        const tasks: Array<Promise<void>> = []

        // Every viewer's own snapshot of this round (it can arrive a moment after the Host's).
        await Promise.all(viewers.filter((v) => !v.gone).map((v) => v.client.until((s) => s.game?.round?.played === round.played, 10_000).catch(() => null)))
        // Who cuts in this round, by scenario.
        const playing = viewers.filter((v) => !v.away && !v.gone && v.client.last?.game?.round?.played === round.played && v.client.last.game.round.youPlay)
        const choose = (v: Viewer, i: number): boolean => {
          if (scenario === 'random' || round.kind === 'final') return rng.next() >= v.missRate
          if (scenario === 'one-confirms') return roundIndex > 0 || v.index === 3
          if (scenario === 'three-confirm') return [1, 4, 6].includes(v.index)
          if (scenario === 'nobody-confirms') return roundIndex > 0
          return i >= 0
        }
        playing.forEach((v, i) => {
          const cuts = choose(v, i)
          const delay = Math.round(roundMs * (0.05 + rng.next() * 0.6))
          const dropBefore = rng.next() < v.dropBeforeCut
          const dropAfter = rng.next() < v.dropAfterCut
          const position = aim(v.skill)
          tasks.push(
            (async () => {
              await sleep(delay)
              if (dropBefore) {
                v.client.socket.disconnect()
                v.away = true
                return
              }
              if (!cuts) return
              const r = await v.client.send<{ position: number }>(C2S.cut, { played: round.played, position })
              if (!r?.ok) {
                problems.push(`viewer ${v.index} cut refused: ${r && !r.ok ? r.error : 'no reply'}`)
                return
              }
              if (dropAfter) {
                v.client.socket.disconnect()
                v.away = true
                confirmedDrops.push(v)
              }
            })(),
          )
        })
        // The Host cuts too (and sometimes misses).
        tasks.push(
          (async () => {
            await sleep(Math.round(roundMs * (0.1 + rng.next() * 0.5)))
            if (scenario === 'random' && rng.next() < 0.1) return
            const r = await host.send(C2S.cut, { played: round.played, position: aim(6) })
            if (!r?.ok) problems.push(`host cut refused: ${r && !r.ok ? r.error : 'no reply'}`)
          })(),
        )
        await Promise.all(tasks)

        const closed = await host.until((s) => s.phase === 'round-closed' || s.phase === 'final-closed', roundMs + 10_000)
        // Reveal on the space bar (the server ignores presses during its short cooldown).
        for (let i = 0; i < 60; i++) {
          const r = await host.send(C2S.advance)
          if (r?.ok) break
          await sleep(100)
        }
        const after = await host.until((s) => s.phase === 'revealed' || s.phase === 'finished', 10_000)
        // Viewers who dropped out come back with their device token.
        for (const v of viewers.filter((x) => x.away)) {
          v.client = await openClient(server.url, v.client.token)
          await v.client.send(C2S.hello, { token: v.client.token, role: 'viewer', room })
          v.away = false
        }
        await Promise.all(viewers.filter((v) => !v.gone).map((v) => v.client.until((s) => s.phase === after.phase, 10_000).catch(() => null)))
        if (after.phase === 'finished' && after.game?.final) {
          const f = after.game.final
          finals.push(f)
          rounds.push({
            game,
            kind: 'final',
            number: closed.game?.round?.number ?? 0,
            replay: false,
            players: 1,
            cuts: f.challenger ? 1 : 0,
            missed: f.challenger ? 0 : 1,
            places: 1,
            advancing: 0,
            eliminated: 0,
            tie: '',
            host: f.host ? judgeCut(f.host.left, f.host.right).headline : 'Missed',
            saved: false,
          })
          checkFinal(f, problems)
          break
        }
        const rv = after.game?.reveal as RevealView
        rounds.push({
          game,
          kind: 'qualifying',
          number: rv.number,
          replay: rv.replay,
          players: rv.players,
          cuts: rv.cutCount,
          missed: rv.missedCount,
          places: rv.places,
          advancing: rv.advancing,
          eliminated: rv.eliminated,
          tie: rv.tie
            ? `${rv.tie.method === 'random-draw' ? `${rv.tie.drawFrom} for ${rv.tie.drawSpots}, draw` : `${rv.tie.tied} for ${rv.tie.spots}, earlier`}`
            : '',
          host: rv.host ? judgeCut(rv.host.left, rv.host.right).headline : 'Missed',
          saved: rv.hostSaved,
        })
        checkReveal(rv, closed, problems)
        for (const v of confirmedDrops) {
          const you = v.client.last?.game?.reveal?.you
          if (v.client.last?.game?.reveal?.played !== rv.played || !you?.cut) problems.push(`viewer ${v.index}: confirmed cut lost after a disconnect`)
        }
        // Some eliminated viewers close the tab for good (to watch the final on the stream).
        for (const v of viewers) {
          if (v.gone || !v.leavesWhenOut || v.client.last?.you.status !== 'out') continue
          v.client.socket.disconnect()
          v.gone = true
        }
        for (let i = 0; i < 60; i++) {
          const r = await host.send(C2S.advance)
          if (r?.ok) break
          await sleep(100)
        }
        roundIndex++
      }
    }

    // Every logged score must be the pixel count of the round's cake.
    const cakes = new Map<number, ReturnType<typeof generateCake>>()
    const seeds = new Map<string, number>()
    for (const e of server.memory.events) {
      if (e.type === 'round_opened') seeds.set(`${e.game}|${e.played}`, e.cakeSeed as number)
      if (e.type !== 'cut') continue
      const seed = seeds.get(`${e.game}|${e.played}`) as number
      let cake = cakes.get(seed)
      if (!cake) {
        cake = generateCake(seed)
        cakes.set(seed, cake)
      }
      const counts = splitAt(cake, e.position as number)
      if (counts.left !== e.left || counts.right !== e.right) problems.push(`cut scored ${e.left}/${e.right}, expected ${counts.left}/${counts.right}`)
      if (e.deviation !== Math.abs(counts.left - counts.right)) problems.push('deviation does not match the pixel counts')
    }
    const stats = summarizeGames(server.memory.events)
    printTable(rounds, finals, stats, log)
    return { rounds, finals, stats, problems }
  } finally {
    for (const v of viewers) v.client.socket.disconnect()
    await server.close()
  }
}

function checkReveal(rv: RevealView, closed: Snapshot, problems: string[]): void {
  const places = closed.game?.round?.places ?? 0
  if (rv.replay) {
    if (rv.cutCount !== 0 || rv.advancing !== 0 || rv.eliminated !== 0) problems.push('a replay must have nobody cutting, advancing or out')
    return
  }
  if (rv.advancing !== Math.min(places, rv.cutCount)) problems.push(`round ${rv.number}: ${rv.advancing} advanced, expected min(${places}, ${rv.cutCount})`)
  if (rv.advancing + rv.eliminated !== rv.players) problems.push(`round ${rv.number}: advancing + out != players`)
  if (rv.places !== places) problems.push(`round ${rv.number}: places ${rv.places} != ${places}`)
}

function checkFinal(f: FinalView, problems: string[]): void {
  const dev = (c: FinalView['host']): number | null => (c ? Math.abs(c.left - c.right) : null)
  const h = dev(f.host)
  const c = dev(f.challenger)
  let expected: FinalView['winner']
  if (h === null && c === null) expected = 'shared'
  else if (h === null) expected = 'challenger'
  else if (c === null) expected = 'host'
  else if (h < c) expected = 'host'
  else if (c < h) expected = 'challenger'
  else expected = f.hostSaves > 0 ? 'challenger' : 'shared'
  if (f.winner !== expected) problems.push(`final: ${f.winner} won, expected ${expected}`)
}

function printTable(rounds: SimRound[], finals: FinalView[], stats: GameStats[], log: (s: string) => void): void {
  const cols = ['Game', 'Round', 'Players', 'Cut', 'Missed', 'Places', 'Advance', 'Out', 'Tie', 'Host', 'Saved']
  const rows = rounds.map((r) => [
    String(r.game),
    r.kind === 'final' ? 'Final' : `${r.number}${r.replay ? ' (nobody cut)' : ''}`,
    String(r.players),
    String(r.cuts),
    String(r.missed),
    r.kind === 'final' ? '' : String(r.places),
    r.kind === 'final' ? '' : String(r.advancing),
    r.kind === 'final' ? '' : String(r.eliminated),
    r.tie,
    r.host,
    r.saved ? 'yes' : '',
  ])
  const width = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] as string).length)))
  const line = (cells: string[]): string => cells.map((c, i) => c.padEnd(width[i] as number)).join('  ')
  log('')
  log(line(cols))
  log(line(width.map((w) => '-'.repeat(w))))
  for (const r of rows) log(line(r))
  log('')
  finals.forEach((f, i) => {
    const split = (c: FinalView['host']): string => (c ? judgeCut(c.left, c.right).headline : 'Missed')
    const winner = f.winner === 'host' ? 'Host wins' : f.winner === 'challenger' ? 'Challenger wins' : 'Shared win'
    const cap = f.capOn === 'host' ? 'the Host wears the cap' : f.capOn === 'challenger' ? 'the Challenger wears the cap' : 'nobody wears the cap'
    const saves = `${f.hostSaves} ${f.hostSaves === 1 ? 'time' : 'times'}`
    log(`Final ${i + 1}: Host ${split(f.host)} vs Challenger ${split(f.challenger)}. ${winner} (${f.reason}), ${cap}. Host saved ${saves}.`)
  })
  for (const g of stats) {
    const ratio = (r: { count: number; of: number } | null): string => (r ? `${r.count} / ${r.of}` : 'N/A')
    log(
      `Stats ${g.game}: N ${g.n}, median time to cut ${g.medianCutMs === null ? 'N/A' : `${Math.round(g.medianCutMs)} ms`}, saves ${g.privilegeSaves}, still connected at the final ${ratio(g.stillConnectedAtFinal)}, play again ${g.playAgain ? 'yes' : 'no'}, rematch participation ${ratio(g.rematchParticipation)}`,
    )
  }
}

function parseArgs(argv: string[]): SimOptions {
  const o: SimOptions = { n: 8 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string
    const next = (): string => argv[++i] ?? ''
    if (a === '--round-ms') o.roundMs = Number(next())
    else if (a === '--seed') o.seed = Number(next())
    else if (a === '--scenario') o.scenario = next() as Scenario
    else if (a === '--rematch') o.rematch = true
    else if (/^\d+$/.test(a)) o.n = Number(a)
    else
      throw new Error(
        `Unknown argument ${a}. Usage: npm run sim -- <N> [--round-ms 3000] [--seed 1] [--scenario random|one-confirms|three-confirm|nobody-confirms] [--rematch]`,
      )
  }
  if (!(Number.isInteger(o.n) && o.n >= 1)) throw new Error('N must be a whole number >= 1')
  return o
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseArgs(process.argv.slice(2))
  const t0 = Date.now()
  console.log(`Simulating ${options.n} viewers (${options.scenario ?? 'random'}, rounds of ${options.roundMs ?? 3000} ms)...`)
  const result = await runSimulation(options)
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s.`)
  if (result.problems.length) {
    console.error(`Problems:\n${result.problems.map((p) => `  ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log('Checks passed: scores match the pixel counts, only confirmed cuts advance, the final follows the rules.')
  process.exit(0)
}
