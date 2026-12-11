/**
 * Rehearsal bots: test viewers that join an existing Rehearsal room over real sockets, so the Host
 * can rehearse alone. Used by `npm run rehearse` (scripts/rehearse.ts) and the tests.
 *
 * A bot is an ordinary viewer client that says it is a bot (the server refuses bots in Measured
 * rooms and marks them in the log and on the stage). It acts only on what an ordinary viewer
 * receives: its own snapshots. It never sees the Host's cut, other viewers' cuts or anything
 * before a reveal.
 *
 * Each bot waits a different share of its own clock before cutting and has a different skill (the
 * spread of its aim, from near perfect to poor), both drawn from the seed.
 *
 * Scenario "mixed" (the default), in the first game:
 * - one bot disconnects right after its first confirmed cut and stays away;
 * - one bot is not there at the start and joins during the second round (it spectates);
 * - the first other bot to be eliminated leaves before the final;
 * and in the rematch, about half of the eliminated bots that are still connected cut again in the
 * opening round, while the rest stay connected without cutting. From the third game on, every
 * connected bot cuts. Scenario "clean": every bot joins at once, stays, and cuts every round.
 *
 * The bots know what they did, so they can say what the statistics page should show for the
 * room's games (the Rehearsal view): "Still connected at the final" and "Rematch participation" as
 * counts. Real viewers playing among the bots are counted by the page too; the bots then say so.
 */
import { randomBytes } from 'node:crypto'
import { createRng, type Rng } from '../shared/src/profile/rng.ts'
import { type ActReply, C2S, type Snapshot, type SubmitReply, roundTitle } from '../shared/src/protocol.ts'
import type { Ratio } from '../shared/src/stats.ts'
import { type ClientOptions, type ViewerClient, joinViewer, sleep } from './lib/clients.ts'
import { botDelayMs, botRoundSeed, loadBot } from './lib/game-bots.ts'

export type BotScenario = 'mixed' | 'clean'

export interface BotOptions {
  url: string
  room: string
  /** Bots in all (in "mixed", one of them joins late). */
  viewers: number
  scenario?: BotScenario
  seed?: number
  /** Stop by itself after this many finished games (tests); default: run until stopped. */
  games?: number
  log?: (line: string) => void
  transports?: ClientOptions['transports']
}

export interface Expected {
  game: string
  /** Enrolled viewers in the game who are not bots (the page counts them too). */
  realViewers: number
  stillConnectedAtFinal: Ratio | null
  /** Null until a rematch's opening round has been played (N/A on the page if there never is one). */
  rematchParticipation: Ratio | null
}

export interface BotRun {
  /** Resolves when the bots stop: after `games` finished games, after stop(), or on an error. */
  done: Promise<Expected[]>
  stop(): Promise<Expected[]>
  expected(): Expected[]
}

export class BotRefused extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

type Role = 'normal' | 'dropper' | 'late'

interface Bot {
  index: number
  name: string
  token: string
  role: Role
  /** 0 (poor) to 1 (near perfect), passed to the game's bot. */
  skill: number
  /** Share of its own clock it waits before cutting. */
  wait: number
  rng: Rng
  client: ViewerClient | null
  /** Left for good (the dropper after its cut, the leaver before the final, or stopped). */
  gone: boolean
  /** Per game: the bot was enrolled (it played in it). */
  enrolled: Set<string>
  /** Per game: eliminated in a qualifying round (as the bot saw it, or inferred for the dropper). */
  eliminated: Set<string>
  /** Per game: the bot confirmed a cut in the opening round (round 1 or a replay of it, or a final the game starts with). */
  openingCut: Set<string>
  /** Rounds (game|played) the bot has handled. */
  handled: Set<string>
  /** What the bot did in the round, printed at the reveal. */
  note: Map<string, string>
}

const ROLE_TEXT: Record<Role, string> = { normal: '', dropper: ', leaves after its first cut', late: ', joins during round 2' }

export function startBots(options: BotOptions): BotRun {
  const n = options.viewers
  if (!(Number.isInteger(n) && n >= 1 && n <= 200)) throw new Error('--viewers must be a whole number from 1 to 200')
  const scenario = options.scenario ?? 'mixed'
  const seed = options.seed ?? 1
  const rng = createRng(seed)
  const log = options.log ?? ((line: string) => console.log(line))
  const transports = options.transports ?? ['websocket']
  const mixed = scenario === 'mixed' && n >= 3

  // Skills from near perfect (1) to poor (0) and waits from 10 % to 75 % of the
  // clock, each spread over the bots in a seeded order.
  const order = (): number[] => {
    const a = Array.from({ length: n }, (_, i) => i)
    for (let i = n - 1; i > 0; i--) {
      const j = rng.int(0, i)
      ;[a[i], a[j]] = [a[j] as number, a[i] as number]
    }
    return a
  }
  const skillRank = order()
  const waitRank = order()
  const spread = (rank: number, lo: number, hi: number): number => (n === 1 ? lo : lo + ((hi - lo) * rank) / (n - 1))
  const bots: Bot[] = Array.from({ length: n }, (_, i) => ({
    index: i,
    name: `bot ${i + 1}`,
    token: randomBytes(16).toString('hex'),
    role: 'normal' as Role,
    skill: spread(skillRank[i] as number, 1, 0),
    wait: spread(waitRank[i] as number, 0.1, 0.75),
    rng: createRng(((seed >>> 0) * 1_000_003 + i * 7919) >>> 0),
    client: null,
    gone: false,
    enrolled: new Set(),
    eliminated: new Set(),
    openingCut: new Set(),
    handled: new Set(),
    note: new Map(),
  }))
  if (mixed) {
    // The dropper is the poorest aim (likely out anyway); the late bot is the last.
    const poorest = bots.filter((b) => b.index !== n - 1).sort((a, b) => a.skill - b.skill)[0] as Bot
    poorest.role = 'dropper'
    ;(bots[n - 1] as Bot).role = 'late'
  }

  let stopped = false
  let finishedGames = 0
  let leaverChosen = false
  let lateJoined = false
  let resolveDone: (e: Expected[]) => void = () => undefined
  let rejectDone: (e: unknown) => void = () => undefined
  const done = new Promise<Expected[]>((resolve, reject) => {
    resolveDone = resolve
    rejectDone = reject
  })
  const games: string[] = []
  /** Per game: enrolled viewers in all (from the snapshots' n) and whether its final opened. */
  const gameN = new Map<string, number>()
  /** Per game: how many of the enrolled viewers the server counts as bots. */
  const gameBots = new Map<string, number>()
  const finalOpened = new Map<string, { connectedEliminated: Set<number> }>()
  const rematchOf = new Map<string, string>()
  const printed = new Set<string>()

  /** Words for an entry at the reveal, from each game's bot. */
  const describers = new Map<string, (entry: unknown) => string>()

  const connectedBots = (): Bot[] => bots.filter((b) => b.client && !b.gone && b.client.socket.connected)

  function expected(): Expected[] {
    return games.map((game) => {
      const enrolled = bots.filter((b) => b.enrolled.has(game))
      const out = enrolled.filter((b) => b.eliminated.has(game))
      const realViewers = Math.max(0, (gameN.get(game) ?? 0) - (gameBots.get(game) ?? 0))
      const atFinal = finalOpened.get(game)
      const stillConnectedAtFinal = atFinal ? { count: out.filter((b) => atFinal.connectedEliminated.has(b.index)).length, of: out.length } : null
      const next = [...rematchOf.entries()].find(([, prev]) => prev === game)?.[0]
      const nextPlayed = next !== undefined && printed.has(`opening|${next}`)
      const rematchParticipation = nextPlayed && next ? { count: out.filter((b) => b.openingCut.has(next)).length, of: out.length } : null
      return { game, realViewers, stillConnectedAtFinal, rematchParticipation }
    })
  }

  function printExpected(game: string): void {
    const e = expected().find((x) => x.game === game)
    if (!e) return
    const ratio = (r: Ratio | null, na: string): string => (r ? (r.of === 0 ? 'N/A (0 / 0)' : `${r.count} / ${r.of}`) : na)
    log(`Expected on /stats (Show rehearsal games) for game ${game}:`)
    log(`  Still connected at the final: ${ratio(e.stillConnectedAtFinal, 'N/A (the final did not open)')}`)
    log(`  Rematch participation: ${ratio(e.rematchParticipation, 'N/A until the rematch has played its opening round')}`)
    if (e.realViewers > 0) log(`  ${e.realViewers} real ${e.realViewers === 1 ? 'viewer' : 'viewers'} also played: the page counts them too, the bots cannot.`)
  }

  /** Inferred for the dropper (away): out unless it is the only possible Challenger. */
  function inferDropper(game: string): void {
    const dropper = bots.find((b) => b.role === 'dropper' && b.gone && b.enrolled.has(game))
    if (!dropper) return
    const someoneIn = bots.some((b) => b !== dropper && b.client?.last?.game?.id === game && b.client.last.you.status === 'challenger')
    const realViewers = (gameN.get(game) ?? 0) - (gameBots.get(game) ?? 0)
    // With real viewers in the game and no bot as the Challenger, a person is the likelier Challenger.
    if (someoneIn || realViewers > 0) dropper.eliminated.add(game)
  }

  function onState(bot: Bot, s: Snapshot): void {
    if (stopped) return
    const g = s.game
    if (!g || s.phase === 'lobby') return
    gameN.set(g.id, g.n)
    gameBots.set(g.id, g.bots)
    if (!games.includes(g.id)) {
      games.push(g.id)
      const prev = games.at(-2)
      if (g.rematch && prev) rematchOf.set(g.id, prev)
    }
    if (s.you.status !== 'late') bot.enrolled.add(g.id)
    const r = g.round
    // The late bot joins during the second round of the first game.
    if (mixed && !lateJoined && games.length === 1 && r?.open && r.kind === 'qualifying' && r.number >= 2) {
      lateJoined = true
      void connectBot(bots.find((b) => b.role === 'late') as Bot)
    }
    if (s.phase === 'final-open' && !finalOpened.has(g.id)) {
      inferDropper(g.id)
      const connectedEliminated = new Set(connectedBots().map((b) => b.index))
      finalOpened.set(g.id, { connectedEliminated })
    }
    if (r && !describers.has(r.game)) void loadBot(r.game).then((b) => b?.describe && describers.set(r.game, (e) => b.describe?.(e) ?? ''))
    if (r?.open && r.youPlay && !r.yours) void planCut(bot, s)
    if (s.phase === 'revealed' || s.phase === 'finished') onReveal(bot, s)
  }

  async function planCut(bot: Bot, s: Snapshot): Promise<void> {
    const g = s.game
    const r = g?.round
    if (!g || !r) return
    const key = `${g.id}|${r.played}`
    if (bot.handled.has(key)) return
    bot.handled.add(key)
    const opening = (r.kind === 'qualifying' && r.number === 1) || (r.kind === 'final' && g.plan.length === 0)
    // The rematch's opening round: about half of the eliminated bots cut again.
    const prev = rematchOf.get(g.id)
    if (mixed && opening && prev && games.indexOf(g.id) === 1 && bot.eliminated.has(prev)) {
      const eliminatedStill = bots.filter((b) => b.eliminated.has(prev) && !b.gone).sort((a, b) => a.index - b.index)
      if (eliminatedStill.indexOf(bot) % 2 === 1) {
        bot.note.set(key, 'stayed connected without cutting')
        return
      }
    }
    // The round's game decides the entry from what a player sees: the public task.
    const gameBot = await loadBot(r.game)
    if (!gameBot) {
      bot.note.set(key, `has no bot for ${r.game}`)
      return
    }
    // Its own clock: a share of the time left when the round reached it, never past 1 s before zero,
    // and never past 2 s before the game's next checkpoint (a call at 60 s, for example).
    const delay = botDelayMs(r.durationMs, r.durationMs - r.endsInMs, r.checkpointsMs, bot.wait)
    const started = Date.now()
    setTimeout(async () => {
      if (stopped || bot.gone || !bot.client) return
      const client = bot.client
      // The game's bot plays through legal actions, seeing only this phone's own snapshots.
      const submission = await gameBot
        .play({
          task: r.task,
          seed: botRoundSeed(seed, bot.index, r.seed),
          skill: bot.skill,
          view: () => (client.last?.game?.round?.played === r.played ? (client.last.game.round.mine ?? null) : null),
          act: async (action) => {
            const reply = (await client.send(C2S.act, { played: r.played, action })) as ActReply | null
            if (!reply?.ok) throw new Error(reply && !reply.ok ? reply.error : 'no reply')
            // Wait for the snapshot that holds the action's effect.
            await sleep(30)
            return reply.reply
          },
        })
        .catch(() => null)
      if (submission === null || stopped || bot.gone) {
        bot.note.set(key, 'made no entry')
        return
      }
      const reply = (await client.send(C2S.submit, { played: r.played, submission })) as SubmitReply | null
      if (!reply?.ok) {
        bot.note.set(key, `cut refused (${reply && !reply.ok ? reply.error : 'no reply'})`)
        return
      }
      const secs = ((Date.now() - started) / 1000).toFixed(1)
      bot.note.set(key, `confirmed a cut after ${secs} s`)
      if (opening) bot.openingCut.add(g.id)
      if (mixed && bot.role === 'dropper' && games.length === 1) {
        bot.note.set(key, `confirmed a cut after ${secs} s, then disconnected and stays away`)
        bot.gone = true
        client.socket.disconnect()
      }
    }, delay)
  }

  /** A Points (Party) game: each bot's place and points per round, then the final standings. */
  function onPointsReveal(bot: Bot, s: Snapshot): void {
    const g = s.game
    const pts = g?.points
    if (!g || !pts) return
    if (s.phase === 'revealed' && pts.reveal && g.round) {
      const rv = pts.reveal
      const key = `${g.id}|${g.round.played}`
      if (bot.handled.has(`reveal|${key}`)) return
      bot.handled.add(`reveal|${key}`)
      const mine = pts.you?.round
      if (mine) {
        const describe = describers.get(rv.game)
        const entry = mine.entry ? (describe?.(mine.entry) ?? 'an entry') : 'no entry'
        const did = bot.note.get(key)
        bot.note.set(
          `printed|${key}`,
          `${bot.name}: ${[did, entry, mine.place ? `place ${mine.place}, ${mine.points} points` : '0 points'].filter(Boolean).join(', ')}`,
        )
      }
      setTimeout(() => {
        if (printed.has(key)) return
        printed.add(key)
        log(
          `Game ${g.id}, Round ${rv.number} (${rv.game})${rv.counted ? '' : `: ${rv.entries} ${rv.entries === 1 ? 'entry' : 'entries'}, fewer than ${rv.minEntries}, no points`}:`,
        )
        for (const b of bots) {
          const line = b.note.get(`printed|${key}`)
          if (line) log(`  ${line}`)
        }
      }, 400)
    }
    if (s.phase === 'finished' && pts.end && !printed.has(`final|${g.id}`)) {
      printed.add(`final|${g.id}`)
      const e = pts.end
      const win = e.winners.length > 1 ? `joint winners ${e.winners.join(', ')}` : `${e.winners[0]} wins`
      log(
        `Game ${g.id}: ${win}; ${e.cap ? `${e.cap} wears the cap` : e.allEqual ? 'everyone tied, nobody wears the cap' : 'shared last place, nobody wears the cap'}.`,
      )
      setTimeout(() => {
        finishedGames++
        if (options.games !== undefined && finishedGames >= options.games) void stop()
      }, 600)
    }
  }

  function onReveal(bot: Bot, s: Snapshot): void {
    const g = s.game
    if (!g) return
    if (g.points) {
      onPointsReveal(bot, s)
      return
    }
    const played = g.reveal?.played ?? g.final?.played
    if (played === undefined) return
    const key = `${g.id}|${played}`
    if (bot.handled.has(`reveal|${key}`)) return
    bot.handled.add(`reveal|${key}`)
    const you = g.reveal?.you
    const describe = describers.get(g.reveal?.game ?? g.final?.game ?? '')
    const split = (c: unknown): string => (c ? (describe?.(c) ?? 'an entry') : 'no cut')
    let outcome = ''
    if (g.reveal && you) outcome = you.advanced ? `${split(you.entry)}, advances` : `${split(you.entry)}, out`
    if (g.final && s.you.status === 'challenger')
      outcome = `${split(g.final.challenger)}, ${g.final.winner === 'challenger' ? 'wins the final' : g.final.winner === 'host' ? 'wears the cap' : 'shares the win'}`
    if (g.reveal && !g.reveal.replay && s.you.status === 'out' && you) bot.eliminated.add(g.id)
    const did = bot.note.get(key) ?? (you || s.you.status === 'challenger' ? 'did not cut' : '')
    if (did || outcome) bot.note.set(`printed|${key}`, `${bot.name}: ${[did, outcome].filter(Boolean).join(', ')}`)
    // The leaver: the first other bot to be out in the first game leaves before the final.
    if (mixed && !leaverChosen && games.indexOf(g.id) === 0 && s.you.status === 'out' && bot.role === 'normal') {
      leaverChosen = true
      bot.note.set(`printed|${key}`, `${bot.note.get(`printed|${key}`) ?? bot.name}, leaves before the final`)
      bot.gone = true
      bot.client?.socket.disconnect()
    }
    // One summary line per round, once the bots that took part have seen the reveal.
    setTimeout(() => printRound(g.id, played, s), 400)
    if (s.phase === 'finished' && !printed.has(`final|${g.id}`)) {
      printed.add(`final|${g.id}`)
      setTimeout(() => {
        printExpected(g.id)
        const prev = rematchOf.get(g.id)
        if (prev) printExpected(prev)
        finishedGames++
        if (options.games !== undefined && finishedGames >= options.games) void stop()
      }, 600)
    }
  }

  function printRound(game: string, played: number, s: Snapshot): void {
    const key = `${game}|${played}`
    if (printed.has(key)) return
    printed.add(key)
    const g = s.game
    const title = g?.final ? 'Final' : g?.reveal ? roundTitle({ kind: 'qualifying', number: g.reveal.number }) : `Round (${played})`
    log(`Game ${game}, ${title}${g?.reveal?.replay ? ' (nobody cut, replayed)' : ''}:`)
    for (const b of bots) {
      const line = b.note.get(`printed|${key}`) ?? (b.note.get(key) ? `${b.name}: ${b.note.get(key)}` : null)
      if (line) log(`  ${line}`)
    }
    // The opening round of a rematch has been played: participation is known now.
    const opening = g?.reveal?.number === 1 || (g?.final && g.plan.length === 0)
    if (opening && rematchOf.has(game) && !printed.has(`opening|${game}`)) {
      printed.add(`opening|${game}`)
      const prev = rematchOf.get(game) as string
      const e = expected().find((x) => x.game === prev)
      if (e?.rematchParticipation) log(`  Rematch participation for game ${prev} is now known: ${e.rematchParticipation.count} / ${e.rematchParticipation.of}`)
    }
  }

  async function connectBot(bot: Bot): Promise<void> {
    if (stopped) return
    try {
      const client = await joinViewer(options.url, options.room, bot.token, { bot: true, transports })
      bot.client = client
      client.socket.on('state', (s: Snapshot) => onState(bot, s))
      client.socket.on('kicked', (k: { error: string }) => {
        if (stopped) return
        log(`${bot.name} was disconnected by the server: ${k.error}`)
        if (k.error === 'no-room') void fail(new BotRefused('no-room', `Room ${options.room} has expired.`))
      })
      if (client.last) onState(bot, client.last)
      if (bot.role === 'late') log(`${bot.name} joined late (it spectates and plays next game).`)
    } catch (e) {
      const code = (e as { code?: string }).code ?? ''
      if (code === 'measured-room') {
        await fail(
          new BotRefused(
            code,
            `Room ${options.room} is a Measured room. Bots only join Rehearsal rooms, so they can never count in the real statistics. Create a Rehearsal room on /host and try again.`,
          ),
        )
      } else if (code === 'no-room') await fail(new BotRefused(code, `There is no room ${options.room} on ${options.url}. Check the code and the address.`))
      else if (code === 'room-full') log(`${bot.name} could not join: the room is full.`)
      else await fail(e)
    }
  }

  async function fail(e: unknown): Promise<void> {
    if (stopped) return
    stopped = true
    for (const b of bots) b.client?.socket.disconnect()
    rejectDone(e)
  }

  async function stop(): Promise<Expected[]> {
    if (!stopped) {
      stopped = true
      for (const b of bots) {
        b.gone = true
        b.client?.socket.disconnect()
      }
      resolveDone(expected())
    }
    return expected()
  }

  void (async () => {
    log(`Bots joining room ${options.room} (${scenario}, seed ${seed}):`)
    for (const b of bots) {
      log(`  ${b.name}: skill ${b.skill.toFixed(2)}, waits ${Math.round(b.wait * 100)} % of its clock${mixed ? ROLE_TEXT[b.role] : ''}`)
    }
    // The first bot alone says whether the room admits bots at all.
    const first = bots.find((b) => b.role !== 'late') as Bot
    await connectBot(first)
    if (stopped) return
    await Promise.all(bots.filter((b) => b !== first && b.role !== 'late').map((b) => connectBot(b)))
    if (!stopped) log(`${bots.filter((b) => b.client).length} bots are in. Start the game from the controls.`)
  })().catch((e) => void fail(e))

  return { done, stop, expected }
}
