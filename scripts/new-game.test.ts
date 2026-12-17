/**
 * `npm run new-game` end to end, in a temporary copy of the repository (under `.tmp/`, git-ignored,
 * so the copy finds the packages in the repository's node_modules): the command scaffolds a game;
 * no file outside the new game's folder changed; the copy type checks, lints and builds with it, the
 * new game's own tests pass, its server part stays out of the browser bundle; and a server started
 * from the copy plays it solo and in a Rehearsal room with server-run bots.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { type Snapshot, C2S } from '../shared/src/protocol.ts'
import { createRoom, openHost } from './lib/clients.ts'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const ID = 'guess-test'
const ORGANIZER = 'organizer-token-for-the-scaffold-test'
const ADMIN = 'admin-token-for-the-scaffold-test'

let copy = ''
let server: ChildProcess | null = null

afterAll(async () => {
  // Our own child process only, by its handle; the copy once it has exited (Windows keeps its folder busy until then).
  const child = server
  if (child && child.exitCode === null) {
    await new Promise<void>((done) => {
      child.once('exit', () => done())
      child.kill()
    })
  }
  if (copy?.startsWith(join(ROOT, '.tmp'))) rmSync(copy, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

/** The working tree as git sees it: tracked and new files, without anything ignored. */
function repositoryFiles(): string[] {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out.split('\0').filter((f) => f && existsSync(join(ROOT, f)))
  } catch {
    // No git here (the Docker build has neither the program nor the history): every file but what
    // git and the build ignore.
    const skip = new Set(['node_modules', 'dist', 'data', 'coverage', '.git', '.verify', '.tmp', '.vite', 'reference'])
    const out: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name
        if (e.isDirectory()) {
          if (!skip.has(e.name)) walk(rel)
        } else if (!/\.log$/.test(e.name) && e.name !== 'build.json' && !e.name.startsWith('.env')) out.push(rel)
      }
    }
    walk('')
    return out
  }
}

/** Every file under `dir` (but node_modules, build output and data) with its digest. */
function digests(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) {
        if (!['node_modules', 'dist', 'data', '.vite'].includes(e.name)) walk(p)
      } else out.set(relative(dir, p).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(p)).digest('hex'))
    }
  }
  walk(dir)
  return out
}

function run(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { cwd: copy, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? filesIn(join(dir, d.name)) : [join(dir, d.name)]))
}

async function json(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Record<string, unknown>> {
  const r = await fetch(url, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })
  return (await r.json()) as Record<string, unknown>
}

describe('npm run new-game', () => {
  it('scaffolds a working game without changing the foundation', async () => {
    mkdirSync(join(ROOT, '.tmp'), { recursive: true })
    copy = mkdtempSync(join(ROOT, '.tmp', 'new-game-'))
    for (const f of repositoryFiles()) {
      mkdirSync(dirname(join(copy, f)), { recursive: true })
      copyFileSync(join(ROOT, f), join(copy, f))
    }
    const before = digests(copy)

    // The command.
    const said = run(process.execPath, ['--experimental-strip-types', '--no-warnings', 'scripts/new-game.ts', ID])
    expect(said).toContain(`games/${ID}/`)
    expect(() => run(process.execPath, ['--experimental-strip-types', '--no-warnings', 'scripts/new-game.ts', ID])).toThrow()
    expect(() => run(process.execPath, ['--experimental-strip-types', '--no-warnings', 'scripts/new-game.ts', 'Not An Id'])).toThrow()

    // Nothing outside the new folder changed; the folder holds the game.
    const after = digests(copy)
    for (const [path, digest] of before) expect(after.get(path), path).toBe(digest)
    const added = [...after.keys()].filter((p) => !before.has(p)).sort()
    expect(added).toEqual(['bot.ts', 'client.ts', 'game.test.ts', 'game.ts', 'server.ts', 'style.css', 'view.ts', 'words.ts'].map((f) => `games/${ID}/${f}`))

    // It type checks and lints like every game, and its own tests pass.
    run(process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'games'])
    run(process.execPath, [join(ROOT, 'node_modules', '@biomejs', 'biome', 'bin', 'biome'), 'check', `games/${ID}`])
    const tests = run(process.execPath, [join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', `games/${ID}`])
    expect(tests).toMatch(/5 passed/)

    // The client builds with it; the server part stays out of the bundle.
    await build({
      configFile: join(copy, 'client', 'vite.config.ts'),
      configLoader: 'runner',
      root: join(copy, 'client'),
      logLevel: 'silent',
      build: { outDir: join(copy, 'client', 'dist'), emptyOutDir: true },
    })
    const bundle = filesIn(join(copy, 'client', 'dist'))
      .filter((f) => /\.(js|css|html)$/.test(f))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
    expect(bundle).toContain('One guess, final once you lock it in.')
    expect(bundle).not.toContain('Guess a whole number from')

    // A server from the copy plays it.
    server = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'server/src/main.ts'], {
      cwd: copy,
      env: {
        ...process.env,
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_DIR: join(copy, 'data'),
        APP_ENV: 'dev',
        ORGANIZER_TOKEN: ORGANIZER,
        ADMIN_TOKEN: ADMIN,
        ROUND_MS: '6000',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const port = await new Promise<number>((done, fail) => {
      let out = ''
      server?.stdout?.on('data', (b: Buffer) => {
        out += b.toString()
        const m = /on port (\d+)/.exec(out)
        if (m) done(Number(m[1]))
      })
      server?.stderr?.on('data', (b: Buffer) => {
        out += b.toString()
      })
      server?.on('exit', () => fail(new Error(`the server stopped: ${out}`)))
    })
    const url = `http://127.0.0.1:${port}`

    // Solo: listed (every game is visible at the first start), the practice step played, its result.
    const player = (await json(`${url}/api/solo/player`, { method: 'POST' })).id as string
    const headers = { 'X-Solo-Player': player }
    const solo = (await json(`${url}/api/solo`, { headers })).games as Array<{ id: string }>
    expect(solo.map((g) => g.id)).toContain(ID)
    await json(`${url}/api/solo/${ID}/0`, { body: {}, headers })
    const done = (await json(`${url}/api/solo/${ID}/0/submit`, { body: { submission: { guess: 5 } }, headers })).view as Record<string, unknown>
    expect(done).toMatchObject({ finished: true, locked: { guess: 5 } })
    expect((done.result as { entry: { off: number } }).entry.off).toBeGreaterThanOrEqual(0)
    expect((await fetch(`${url}/solo/${ID}/0`)).status).toBe(200)

    // A Rehearsal room (Party) with three server-run bots: a counted round, then the final standings.
    const created = await createRoom(url, ORGANIZER, 'rehearsal', { preset: 'party', playlist: [ID] })
    const host = await openHost(url, created.room, { secret: created.secret }, { transports: ['websocket'] })
    expect(await host.send(C2S.addBots, { count: 3 })).toMatchObject({ ok: true, added: 3 })
    await host.until((s) => s.botsJoined === 3, 10_000)
    expect(await host.start()).toMatchObject({ ok: true })
    await host.until((s) => s.phase === 'round-closed', 20_000)
    await host.advance()
    const revealed = (await host.until((s) => s.phase === 'revealed', 10_000)) as unknown as Snapshot
    const rv = revealed.game?.points?.reveal
    expect(rv).toMatchObject({ game: ID, counted: true, entries: 3 })
    await host.advance()
    const end = (await host.until((s) => s.phase === 'finished', 10_000)) as unknown as Snapshot
    expect(end.game?.points?.end?.winners.length).toBeGreaterThan(0)
    host.socket.disconnect()
  }, 300_000)
})
