/**
 * The Judge's Rule keeps its answers on the server.
 *
 * The recognisable test answer is each puzzle's `answer` string ("Striped squares. G YES, H NO, J
 * NO."), which exists only in the server-only puzzle file, together with the rule in words.
 * - The built browser bundle contains no puzzle's answer, no rule in words and no part of the
 *   server-only analysis.
 * - In a real room over sockets, nothing any role receives before the reveal gives the answer away:
 *   no rule, no final verdicts, no answer string; the stage gets no player's cards or answers; each
 *   player's own view holds only the cards that player asked about (their private verdicts).
 *   After the reveal the rule is there, so the check can see it.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { describe, expect, it } from 'vitest'
import { type Client, createRoom, joinViewer, openHost, openStage, sleep } from '../../scripts/lib/clients.ts'
import { createGameServer } from '../../server/src/app.ts'
import { DEFAULTS } from '../../server/src/config.ts'
import { DEFAULT_GAMES_DIR, registryOf } from '../../server/src/games.ts'
import { token } from '../../server/src/test-helpers.ts'
import { facts } from './game.ts'
import { DAYS, PRACTICE, type Puzzle } from './puzzles.server.ts'
import { ruleWords } from './rules.ts'
import judge, { judgeTask } from './server.ts'
import type { RunView } from './view.ts'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')
const PUZZLES: Puzzle[] = [PRACTICE, DAYS[1] as Puzzle, DAYS[2] as Puzzle, DAYS[3] as Puzzle]

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? filesIn(join(dir, d.name)) : [join(dir, d.name)]))
}

describe("The Judge's Rule's answers stay on the server", () => {
  it('are not in the built browser bundle', async () => {
    const out = mkdtempSync(join(tmpdir(), 'dd-bundle-'))
    try {
      await build({
        configFile: join(ROOT, 'client', 'vite.config.ts'),
        // The config imports workspace TypeScript; the runner loader handles it inside the test process.
        configLoader: 'runner',
        root: join(ROOT, 'client'),
        logLevel: 'silent',
        build: { outDir: out, emptyOutDir: true },
      })
      const text = filesIn(out)
        .filter((f) => /\.(js|css|html)$/.test(f))
        .map((f) => readFileSync(f, 'utf8'))
        .join('\n')
      // The game's browser part is in the bundle (so the search is meaningful)...
      expect(text).toContain('Three cards are held back for the final verdicts.')
      // ...and no answer, no rule in words, nothing of the server-only analysis.
      for (const p of PUZZLES) {
        expect(text).not.toContain(p.answer)
        // The rule as the Judge states it (single words like "striped" are public card properties).
        expect(text).not.toContain(`The rule: ${ruleWords(p.rule)}`)
      }
      for (const word of ['shortestProof', 'at-least-two', 'exactly two dots', 'ROOM_PUZZLES']) expect(text).not.toContain(word)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  }, 120_000)

  it("reach no role before the reveal beyond a player's own verdicts", async () => {
    const ORGANIZER = 'organizer-token-for-the-judge-tests'
    const server = await createGameServer(
      { ...DEFAULTS, appEnv: 'dev', port: 0, host: '127.0.0.1', logDir: null, organizerToken: ORGANIZER },
      { quiet: true, games: registryOf(DEFAULT_GAMES_DIR, new Map([[facts.id, judge as never]])) },
    )
    const clients: Array<Client<unknown>> = []
    const ws = { transports: ['websocket' as const] }
    try {
      const created = await createRoom(server.url, ORGANIZER, 'measured', facts.id)
      const host = await openHost(server.url, created.room, { secret: created.secret, token: token(900) }, ws)
      const stage = await openStage(server.url, created.room, ws)
      const viewers: Array<Client<unknown>> = []
      for (let i = 1; i <= 3; i++) viewers.push(await joinViewer(server.url, created.room, token(i), ws))
      clients.push(host, stage, ...viewers)
      expect(await host.start()).toMatchObject({ ok: true })
      const round = (await host.until((s) => s.phase === 'round-open', 5000)).game?.round
      if (!round) throw new Error('no round')
      const puzzle = judgeTask(round.seed).puzzle
      // Each viewer asks about a different card, calls and answers; the Host too.
      const askedBy = new Map<Client<unknown>, string>()
      for (const [i, v] of viewers.entries()) {
        const card = puzzle.investigation[i] as string
        askedBy.set(v, card)
        expect(await v.send('act', { played: round.played, action: { type: 'ask', card } })).toMatchObject({ ok: true, reply: { card: { id: card } } })
        await v.send('act', { played: round.played, action: { type: 'call' } })
        for (let k = 0; k < 3; k++) await v.send('act', { played: round.played, action: { type: 'answer', index: k, yes: k % 2 === 0 } })
        await v.send('submit', { played: round.played, submission: {} })
      }
      await host.send('act', { played: round.played, action: { type: 'call' } })
      await host.send('act', { played: round.played, action: { type: 'answer', index: 0, yes: true } })
      await host.send('submit', { played: round.played, submission: {} })
      await host.until((s) => s.phase === 'round-closed', 5000)
      await sleep(200)

      const before = clients.map((c) => JSON.stringify(c.received))
      const marks = clients.map((c) => c.received.length)
      const secrets = [puzzle.answer, ruleWords(puzzle.rule)]
      for (const [i, text] of before.entries()) {
        expect(text.length, `client ${i} received something`).toBeGreaterThan(100)
        for (const s of secrets) expect(text, `client ${i}`).not.toContain(s)
        expect(text).not.toMatch(/"verdicts":\[(true|false)/)
        expect(text).not.toMatch(/"rule":"/)
      }
      // The stage never gets a player's cards or answers.
      expect(before[1]).not.toContain('"asked"')
      expect(before[1]).not.toContain('"answers"')
      // Each viewer's own view holds only the cards that viewer asked about.
      for (const v of viewers) {
        const own = askedBy.get(v)
        for (const m of v.received) {
          const mine = (m.data as { game?: { round?: { mine?: RunView | null } } } | null)?.game?.round?.mine
          if (mine) expect(mine.asked.map((a) => a.card.id).every((id) => id === own)).toBe(true)
        }
      }

      // The reveal: now the rule is on the stage, so the check above could have seen it.
      host.received.length = 0
      await host.advance()
      await stage.until((s) => (s as { phase: string }).phase === 'revealed', 5000)
      const after = JSON.stringify(stage.received.slice(marks[1]))
      expect(after).toContain(ruleWords(puzzle.rule))
    } finally {
      for (const c of clients) c.socket.disconnect()
      await server.close()
    }
  }, 60_000)
})
