/**
 * Rehearse alone: join an existing Rehearsal room with test bots.
 *
 *   npm run rehearse -- --room <CODE> [--viewers 8] [--url http://localhost:8090]
 *                       [--scenario mixed|clean] [--seed 1] [--games N]
 *
 * Needs no organizer or admin token: the bots join with the room code like any viewer, and the
 * server only admits them to Rehearsal rooms. Prints what each bot did per round and, after each
 * game, what the statistics page should show for it. Ctrl+C disconnects the bots cleanly and
 * prints the expected numbers once more. See scripts/bots.ts and the README.
 */
import { normalizeRoomCode } from '../shared/src/room-code.ts'
import { BotRefused, type BotScenario, startBots } from './bots.ts'

const USAGE = 'Usage: npm run rehearse -- --room <CODE> [--viewers 8] [--url http://localhost:8090] [--scenario mixed|clean] [--seed 1] [--games N]'

function parse(argv: string[]): { room: string; viewers: number; url: string; scenario: BotScenario; seed: number; games?: number } {
  const o: { room: string; viewers: number; url: string; scenario: BotScenario; seed: number; games?: number } = {
    room: '',
    viewers: 8,
    url: 'http://localhost:8090',
    scenario: 'mixed',
    seed: 1,
  }
  // In PowerShell, npm's shim drops the "--" and npm keeps the flag names for itself: only the
  // values arrive ("ABCD 8 https://..."). Recognize those by their shape where it is unambiguous.
  if (argv.length > 0 && argv.every((a) => !a.startsWith('--'))) {
    const numbers = argv.filter((a) => /^\d+$/.test(a))
    for (const a of argv) {
      if (normalizeRoomCode(a)) o.room = a
      else if (/^https?:\/\//.test(a)) o.url = a.replace(/\/+$/, '')
      else if (a === 'mixed' || a === 'clean') o.scenario = a
      else if (!/^\d+$/.test(a)) throw new Error(`Unknown argument ${a}. ${USAGE}`)
    }
    if (numbers.length > 1) {
      throw new Error(
        'The flag names did not arrive (PowerShell drops the "--" before npm), so several numbers are ambiguous. ' +
          "Write npm run rehearse '--' --room ... (with the -- quoted), or npm.cmd run rehearse -- --room ...",
      )
    }
    if (numbers.length === 1) o.viewers = Number(numbers[0])
    argv = []
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string
    const next = (): string => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value. ${USAGE}`)
      return v
    }
    if (a === '--room') o.room = next()
    else if (a === '--viewers') o.viewers = Number(next())
    else if (a === '--url') o.url = next().replace(/\/+$/, '')
    else if (a === '--scenario') {
      const s = next()
      if (s !== 'mixed' && s !== 'clean') throw new Error(`--scenario is mixed or clean. ${USAGE}`)
      o.scenario = s
    } else if (a === '--seed') o.seed = Number(next())
    else if (a === '--games') o.games = Number(next())
    else throw new Error(`Unknown argument ${a}. ${USAGE}`)
  }
  const room = normalizeRoomCode(o.room)
  if (!room) throw new Error(`--room needs the room's four-letter code. ${USAGE}`)
  o.room = room
  if (!Number.isInteger(o.seed)) throw new Error('--seed must be a whole number')
  if (!/^https?:\/\/[^/]+$/.test(o.url)) throw new Error('--url must be an address such as https://play.example.com or http://localhost:8090')
  return o
}

let options: ReturnType<typeof parse>
try {
  options = parse(process.argv.slice(2))
} catch (e) {
  console.error((e as Error).message)
  process.exit(2)
}

const run = startBots({ ...options })
let stopping = false
const stop = async (): Promise<void> => {
  if (stopping) return
  stopping = true
  console.log('\nStopping: disconnecting the bots.')
  const expected = await run.stop()
  if (expected.length) console.log('Expected on /stats (Show rehearsal games):')
  for (const e of expected) {
    const r = (x: { count: number; of: number } | null): string => (x ? (x.of === 0 ? 'N/A (0 / 0)' : `${x.count} / ${x.of}`) : 'N/A')
    console.log(`  Game ${e.game}: still connected at the final ${r(e.stillConnectedAtFinal)}, rematch participation ${r(e.rematchParticipation)}`)
  }
  // Give the sockets a moment to close before leaving.
  setTimeout(() => process.exit(0), 300)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

run.done.then(
  () => void stop(),
  (e) => {
    console.error(e instanceof BotRefused ? `Refused: ${e.message}` : `Stopped: ${(e as Error).message ?? e}`)
    process.exit(1)
  },
)
