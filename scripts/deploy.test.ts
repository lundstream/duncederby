/**
 * The two deploys against a stand-in for git, Portainer and /health that writes down every change it
 * is asked for. What matters most here is what does not happen: nothing changes without --yes,
 * after a refusal, or on any other stack.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { devCommit, type Health, type Options, parseOptions, STACKS, swallowedFlags } from './lib/deploy-rules.ts'
import { deployDev, deployPlay, type Stack, type World } from './lib/deploy-run.ts'

const REPO = 'https://github.com/example/game'
/** The history, oldest first: main is the last one, SIDE is on no branch that counts. */
const [OLD, RUNS, NEXT, MAIN] = ['1', '2', '3', '4'].map((c) => c.repeat(40)) as [string, string, string, string]
const SIDE = 'f'.repeat(40)
const LINE = [OLD, RUNS, NEXT, MAIN]
const TOKEN = 'a-very-secret-organizer-token'
const none: Options = { yes: false, force: false, rollback: false, dryRun: false, commit: null }

const health = (commit: string, environment: string | null, rooms: number | null = 0): Health => ({ ok: true, commit, environment, rooms })

interface Scene {
  dirty?: boolean
  branch?: string
  head?: string
  main?: string
  release?: string | null
  dev?: Health | null
  play?: Health | null
  change?(stacks: Stack[]): void
}

function scene(o: Scene = {}) {
  const env = (which: string, port: string) => [
    { name: 'HOST_PORT', value: port },
    { name: 'ORGANIZER_TOKEN', value: TOKEN },
    { name: 'APP_ENV', value: which },
    { name: 'PUBLIC_URL', value: `https://${which}.example.com` },
    { name: 'BUILD_COMMIT', value: RUNS },
  ]
  const git = (ref: string, url = `${REPO}.git`) => ({ URL: url, ReferenceName: `refs/heads/${ref}` })
  const stacks: Stack[] = [
    { Id: 1, Name: STACKS.play.name, EndpointId: 9, Env: env('play', '1111'), GitConfig: git('release'), AutoUpdate: null },
    { Id: 2, Name: STACKS.dev.name, EndpointId: 9, Env: env('dev', '2222'), GitConfig: git('main'), AutoUpdate: null },
    { Id: 3, Name: 'another-game', EndpointId: 9, Env: [], GitConfig: git('main', 'https://github.com/example/other'), AutoUpdate: null },
  ]
  o.change?.(stacks)
  const state = {
    release: o.release === undefined ? RUNS : o.release,
    dev: o.dev === undefined ? health(NEXT, 'dev') : o.dev,
    play: o.play === undefined ? health(RUNS, null) : o.play,
  }
  /** Everything that changes something outside this process. */
  const changes: string[] = []
  const sent: Array<{ id: number; body: { env: Array<{ name: string; value: string }>; repositoryReferenceName: string } }> = []
  const said: string[] = []
  const hidden: string[] = []
  let clock = 0
  const w: World = {
    portainerHost: 'server.example',
    hide: (v) => void hidden.push(v),
    say: (l) => void said.push(l),
    stop: (m) => {
      throw new Error(m)
    },
    wait: async (ms) => void (clock += ms),
    now: () => clock,
    git(...a) {
      const main = o.main ?? MAIN
      const cmd = a.join(' ')
      if (cmd === 'remote get-url origin') return `${REPO}.git`
      if (cmd === 'status --porcelain') return o.dirty ? ' M file.ts' : ''
      if (cmd === 'rev-parse HEAD') return o.head ?? main
      if (cmd === 'rev-parse --abbrev-ref HEAD') return o.branch ?? 'main'
      if (cmd === 'fetch --quiet origin') return ''
      if (cmd === 'ls-remote origin refs/heads/main') return `${main}\trefs/heads/main`
      if (cmd === 'ls-remote origin refs/heads/release') return state.release ? `${state.release}\trefs/heads/release` : ''
      if (a[0] === 'rev-parse' && a[1] === '--verify') {
        const want = (a[3] as string).replace('^{commit}', '')
        const hit = [...LINE, SIDE].find((c) => c.startsWith(want))
        if (!hit) throw new Error('unknown')
        return hit
      }
      if (a[0] === 'merge-base') {
        const [x, y] = [LINE.indexOf(a[2] as string), LINE.indexOf(a[3] === 'origin/main' ? main : (a[3] as string))]
        if (x < 0 || y < 0 || x > y) throw new Error('not an ancestor')
        return ''
      }
      if (a[0] === 'log') return 'abc1234 One change\ndef5678 Another change'
      if (a[0] === 'push') {
        changes.push(cmd)
        state.release = (a.at(-1) as string).split(':')[0] as string
        return ''
      }
      throw new Error(`unexpected git ${cmd}`)
    },
    async api<T>(method: 'GET' | 'PUT', path: string, body?: unknown): Promise<T> {
      if (method === 'GET' && path === '/api/stacks') return stacks as T
      if (method === 'GET' && path.startsWith('/api/endpoints/')) return { URL: 'unix:///var/run/docker.sock' } as T
      const id = Number(/^\/api\/stacks\/(\d+)\/git\/redeploy\?endpointId=9$/.exec(path)?.[1])
      const stack = stacks.find((s) => s.Id === id)
      if (method !== 'PUT' || !stack) throw new Error(`unexpected ${method} ${path}`)
      const b = body as (typeof sent)[number]['body']
      changes.push(`redeploy ${stack.Name}`)
      sent.push({ id, body: b })
      stack.Env = [...b.env].reverse()
      const commit = b.env.find((e) => e.name === 'BUILD_COMMIT')?.value ?? ''
      if (stack.Name === STACKS.dev.name) state.dev = health(commit, 'dev')
      else state.play = health(commit, commit === OLD ? null : 'play')
      return {} as T
    },
    async health(base) {
      if (base === 'http://server.example:2222') return state.dev
      if (base === 'http://server.example:1111') return state.play
      return null
    },
  }
  return { w, changes, sent, said, hidden, stacks, text: () => said.join('\n') }
}

const refusal = async (run: Promise<void>): Promise<string> =>
  run.then(
    () => 'went ahead',
    (e: Error) => e.message,
  )

describe('npm run deploy:play', () => {
  it('without --yes says what it would do and changes nothing', async () => {
    const s = scene()
    await deployPlay(s.w, none)
    expect(s.said[0]).toBe('play: 2222222 to 3333333')
    expect(s.text()).toContain('2 commits new to play:')
    expect(s.said.at(-1)).toBe('Would move release to 3333333 and redeploy duncederby-prototype. Nothing was changed. Add --yes to go ahead.')
    expect(s.changes).toEqual([])
  })

  it('with --yes moves release to the commit dev reports, then redeploys play and nothing else', async () => {
    const s = scene()
    const before = structuredClone(s.stacks)
    await deployPlay(s.w, { ...none, yes: true })
    // dev's commit, not the newer main; a plain push, which git itself refuses unless it goes forward.
    expect(s.changes).toEqual([`push origin ${NEXT}:refs/heads/release`, 'redeploy duncederby-prototype'])
    expect(s.sent[0]?.body.repositoryReferenceName).toBe('refs/heads/release')
    const value = (n: string) => s.sent[0]?.body.env.find((e) => e.name === n)?.value
    for (const e of before[0]?.Env ?? []) if (e.name !== 'BUILD_COMMIT') expect(value(e.name)).toBe(e.value)
    expect(value('BUILD_COMMIT')).toBe(NEXT)
    expect(s.stacks.slice(1)).toEqual(before.slice(1))
    expect(s.said.at(-1)).toContain('Deployed: play reports 3333333 and environment play')
  })

  it('refuses, changing nothing, whenever a condition is not met', async () => {
    const yes = { ...none, yes: true }
    const cases: Array<[Scene, Options, string]> = [
      [{ dirty: true }, yes, 'uncommitted changes'],
      [{ dev: null }, yes, 'dev does not report a healthy commit'],
      [{ dev: { ...health(NEXT, 'dev'), ok: false } }, yes, 'dev does not report a healthy commit'],
      [{ dev: health(NEXT, 'play') }, yes, 'dev does not report a healthy commit'],
      [{ dev: health(NEXT, 'dev') }, { ...yes, commit: MAIN }, 'dev does not report 4444444 as healthy (it reports 3333333)'],
      [{ dev: health(SIDE, 'dev') }, yes, 'fffffff is not on main'],
      [{ release: MAIN, play: health(MAIN, 'play') }, yes, 'play never goes back without --rollback <commit>'],
      [{ release: null }, yes, 'The branch release does not exist'],
      [{ play: health(RUNS, null, 2) }, yes, '2 rooms are open on play and would end. Wait, or use --force.'],
      [{ play: health(RUNS, null, 1) }, yes, '1 room is open on play and would end'],
      [{ play: null }, yes, 'does not say how many rooms are open'],
      [{}, { ...yes, commit: 'abcdef1' }, 'There is no commit abcdef1'],
      [{}, { ...yes, rollback: true }, 'named explicitly'],
      [{}, { ...yes, rollback: true, commit: NEXT }, 'is not behind release'],
    ]
    for (const [what, options, why] of cases) {
      const s = scene(what)
      expect(await refusal(deployPlay(s.w, options))).toContain(why)
      expect(s.changes).toEqual([])
    }
  })

  it('names every reason at once', async () => {
    const s = scene({ dirty: true, play: health(RUNS, null, 3), dev: health(SIDE, 'dev') })
    const why = await refusal(deployPlay(s.w, none))
    expect(why.split('\n').length).toBeGreaterThanOrEqual(4)
    expect(why).toContain('uncommitted')
    expect(why).toContain('not on main')
    expect(why).toContain('3 rooms')
    // And still what it is about.
    expect(s.text()).toContain('Would move release to fffffff and redeploy duncederby-prototype, if nothing stood in the way.')
  })

  it('goes ahead over open rooms only with --force, and says so', async () => {
    const s = scene({ play: health(RUNS, null, 2) })
    await deployPlay(s.w, { ...none, yes: true, force: true })
    expect(s.text()).toContain('2 rooms are open on play and would end; going ahead because of --force.')
    expect(s.changes).toHaveLength(2)
    // --force lifts the rooms and nothing else.
    const t = scene({ dirty: true })
    expect(await refusal(deployPlay(t.w, { ...none, yes: true, force: true }))).toContain('uncommitted')
    expect(t.changes).toEqual([])
  })

  it('goes back only with --rollback and a named commit, from exactly where release was seen, without asking dev', async () => {
    const s = scene({ dev: null, change: (stacks) => void (stacks[1] as Stack).Env?.splice(0) })
    await deployPlay(s.w, { ...none, rollback: true, commit: '1111111' })
    expect(s.said[0]).toBe('play: 2222222 to 1111111')
    expect(s.changes).toEqual([])
    await deployPlay(s.w, { ...none, rollback: true, commit: '1111111', yes: true })
    expect(s.changes).toEqual([`push --force-with-lease=refs/heads/release:${RUNS} origin ${OLD}:refs/heads/release`, 'redeploy duncederby-prototype'])
  })

  it('finishes a deploy that stopped after release had moved, and does nothing when play is there already', async () => {
    const half = scene({ release: NEXT })
    await deployPlay(half.w, { ...none, yes: true })
    expect(half.text()).toContain('an earlier deploy did not finish')
    expect(half.changes).toEqual(['redeploy duncederby-prototype'])
    const there = scene({ release: NEXT, play: health(NEXT, 'play', 4) })
    await deployPlay(there.w, { ...none, yes: true })
    expect(there.said).toEqual(['play: 3333333 to 3333333', 'Play already runs this commit. Nothing to do.'])
    expect(there.changes).toEqual([])
  })
})

describe('npm run deploy:dev', () => {
  it('redeploys the pushed main on the dev stack and nothing else', async () => {
    const s = scene({ dev: health(NEXT, 'dev', 2) })
    const before = structuredClone(s.stacks)
    await deployDev(s.w, none)
    expect(s.changes).toEqual(['redeploy duncederby-dev'])
    expect(s.sent[0]?.body.repositoryReferenceName).toBe('refs/heads/main')
    expect(s.stacks[0]).toEqual(before[0])
    expect(s.stacks[2]).toEqual(before[2])
    expect(s.said[0]).toBe('dev: 3333333 to 4444444')
    expect(s.text()).toContain('2 open rooms on dev will end.')
    expect(s.said.at(-1)).toContain('Deployed: dev reports 4444444 and environment dev')
  })

  it('refuses what is not committed, not main or not pushed; a dry run only says so', async () => {
    for (const [what, why] of [
      [{ dirty: true }, 'uncommitted'],
      [{ branch: 'try-out' }, 'HEAD is on try-out'],
      [{ head: SIDE }, 'Push first'],
    ] as Array<[Scene, string]>) {
      const s = scene(what)
      expect(await refusal(deployDev(s.w, none))).toContain(why)
      const dry = scene(what)
      await deployDev(dry.w, { ...none, dryRun: true })
      expect(dry.text()).toContain(why)
      expect([...s.changes, ...dry.changes]).toEqual([])
    }
    expect(await refusal(deployDev(scene().w, { ...none, force: true }))).toContain('only option is --dry-run')
  })
})

describe('the stacks', () => {
  it('are refused unless they are what they should be', async () => {
    const cases: Array<[(s: Stack[]) => void, string]> = [
      [(s) => void ((s[1] as Stack).Name = 'renamed'), 'Expected one stack named duncederby-dev'],
      [(s) => void ((s[1] as Stack).GitConfig = { URL: 'https://github.com/example/other', ReferenceName: 'refs/heads/main' }), 'found 0'],
      [(s) => void ((s[1] as Stack).GitConfig = { URL: REPO, ReferenceName: 'refs/heads/release' }), 'not the branch main'],
      [(s) => void ((s[1] as Stack).AutoUpdate = { Interval: '5m' }), 'automatic updates on'],
      [(s) => void ((s[1] as Stack).Env = [{ name: 'APP_ENV', value: 'play' }]), 'must have APP_ENV=dev'],
      [(s) => void (s[1] as Stack).Env?.push({ name: 'ROUND_MS', value: '3000' }), 'ROUND_MS is set'],
    ]
    for (const [change, why] of cases) {
      const s = scene({ change })
      expect(await refusal(deployDev(s.w, none))).toContain(why)
      expect(s.changes).toEqual([])
    }
  })

  it('never say a token, a host port or the server', async () => {
    const s = scene()
    await deployPlay(s.w, { ...none, yes: true })
    await deployDev(s.w, none)
    for (const secret of [TOKEN, '1111:', ':1111', '2222:', ':2222', 'server.example']) expect(s.text()).not.toContain(secret)
    expect(s.hidden).toEqual(expect.arrayContaining([TOKEN, '1111', '2222', 'server.example']))
  })
})

describe('the command line', () => {
  it('reads options with or without dashes, and refuses what it does not know', () => {
    expect(parseOptions(['--yes', '--force'])).toMatchObject({ yes: true, force: true })
    expect(parseOptions(['yes', 'rollback', 'ABCDEF1'])).toMatchObject({ yes: true, rollback: true, commit: 'abcdef1' })
    expect(() => parseOptions(['--yess'])).toThrow('not understood')
    expect(() => parseOptions(['main'])).toThrow('not understood')
    expect(() => parseOptions(['abcdef1', 'abcdef2'])).toThrow('not understood')
  })

  it('never takes a yes or a force from npm, but does take a dry run', () => {
    const npm = { npm_config_yes: 'true', npm_config_force: 'true', npm_config_dry_run: 'true' }
    const o = parseOptions([], npm)
    expect(o).toMatchObject({ yes: false, force: false, dryRun: true })
    expect(swallowedFlags(o, npm)).toEqual(['yes', 'force'])
    expect(swallowedFlags(parseOptions(['yes']), npm)).toEqual(['force'])
  })

  it('trusts dev only when it is healthy, says it is dev and knows its commit', () => {
    expect(devCommit(health(NEXT, 'dev'))).toBe(NEXT)
    expect(devCommit(health(NEXT, null))).toBeNull()
    expect(devCommit(health('unknown', 'dev'))).toBeNull()
    expect(devCommit(null)).toBeNull()
  })

  it('is what package.json runs', () => {
    const { scripts } = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { scripts: Record<string, string> }
    expect(scripts['deploy:dev']).toMatch(/scripts\/deploy\.ts dev$/)
    expect(scripts['deploy:play']).toMatch(/scripts\/deploy\.ts play$/)
    expect(scripts.deploy).toMatch(/scripts\/deploy\.ts alias$/)
  })
})
