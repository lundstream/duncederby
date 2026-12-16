/**
 * The two deploys, step by step, through a `World` that holds git, Portainer and the network: the real
 * one is made in scripts/deploy.ts, and the tests hand in one that only writes down what was asked.
 *
 * Both touch exactly one stack, found by this repository's git URL and its exact name, and only if it
 * is what it should be: it builds its own branch, has automatic updates off and says which
 * environment it is. Every variable goes back as it was; BUILD_COMMIT is the one this code sets.
 */
import { devCommit, type Env, type Health, type Options, planPlay, STACKS, short } from './deploy-rules.ts'

export interface Stack {
  Id: number
  Name: string
  EndpointId: number
  Env: Array<{ name: string; value: string }> | null
  GitConfig: { URL: string; ReferenceName: string } | null
  AutoUpdate: { Interval?: string; Webhook?: string } | null
}

export interface World {
  /** Runs git and returns its output; throws when it fails. */
  git(...args: string[]): string
  /** Calls Portainer; stops on a refusal. `slow` resolves with null instead when it does not answer in time. */
  api<T>(method: 'GET' | 'PUT', path: string, body?: unknown, slow?: boolean): Promise<T | null>
  /** Reads /health at a base address; null when nothing answers. */
  health(base: string): Promise<Health | null>
  /** The host Portainer itself answers on, for a stack on the same machine. */
  portainerHost: string
  /** Never shown in any message from here on. */
  hide(value: string): void
  say(line: string): void
  /** Ends the command with a message. */
  stop(message: string): never
  wait(ms: number): Promise<void>
  now(): number
}

/** "https://github.com/owner/repo" from any form of a GitHub URL, lower case, without ".git". */
export function repoKey(url: string): string {
  return url
    .trim()
    .replace(/^git@github\.com:/i, 'https://github.com/')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

const varOf = (s: Stack, name: string): string => (s.Env ?? []).find((e) => e.name === name)?.value ?? ''
const isAuto = (s: Stack): boolean => !!(s.AutoUpdate && (s.AutoUpdate.Interval || s.AutoUpdate.Webhook))

/** The environment as a comparable string, whatever the order Portainer returns it in. */
const envKey = (env: ReadonlyArray<{ name: string; value: string }>): string =>
  JSON.stringify([...env].map((e) => [e.name, e.value]).sort((a, b) => (a[0] as string).localeCompare(b[0] as string)))

/** One environment's stack, checked to be what it should be. */
export async function findStack(w: World, env: Env): Promise<Stack> {
  const { name, branch } = STACKS[env]
  const mine = repoKey(w.git('remote', 'get-url', 'origin'))
  const all = (await w.api<Stack[]>('GET', '/api/stacks')) ?? []
  const found = all.filter((s) => s.Name === name && s.GitConfig && repoKey(s.GitConfig.URL) === mine)
  if (found.length !== 1) w.stop(`Expected one stack named ${name} built from this repository, found ${found.length}.`)
  const s = found[0] as Stack
  for (const e of s.Env ?? []) if (/TOKEN|SECRET|PASSWORD|KEY|PORT/.test(e.name)) w.hide(e.value)
  if (s.GitConfig?.ReferenceName !== `refs/heads/${branch}`)
    w.stop(`${name} builds ${s.GitConfig?.ReferenceName || 'an unknown reference'}, not the branch ${branch}.`)
  if (isAuto(s)) w.stop(`${name} has automatic updates on; deploys expect them off and do not change them.`)
  if (varOf(s, 'APP_ENV') !== env) w.stop(`${name} must have APP_ENV=${env}.`)
  if (varOf(s, 'ROUND_MS').trim()) w.stop(`ROUND_MS is set on ${name}. It overrides every game's round length; clear it on the stack first.`)
  return s
}

/** Reads a stack's /health on the server's own port, then on its public address. */
export async function healthReader(w: World, s: Stack): Promise<() => Promise<{ via: string; health: Health } | null>> {
  const endpoint = await w.api<{ URL?: string; PublicURL?: string }>('GET', `/api/endpoints/${s.EndpointId}`)
  const hostOf = (u: string | undefined): string | null => {
    if (!u || u.startsWith('unix:') || u.startsWith('npipe:')) return null
    try {
      return new URL(u.includes('://') ? u : `tcp://${u}`).hostname || null
    } catch {
      return null
    }
  }
  const host = hostOf(endpoint?.PublicURL) ?? hostOf(endpoint?.URL) ?? w.portainerHost
  w.hide(host)
  const publicUrl = varOf(s, 'PUBLIC_URL').replace(/\/+$/, '')
  const places = [
    { via: "the server's own port", base: `http://${host}:${varOf(s, 'HOST_PORT') || '8090'}` },
    ...(publicUrl ? [{ via: publicUrl, base: publicUrl }] : []),
  ]
  return async () => {
    for (const p of places) {
      const health = await w.health(p.base)
      if (health) return { via: p.via, health }
    }
    return null
  }
}

/** Redeploys a stack from its branch and waits until /health reports the commit and the environment. */
async function redeploy(w: World, env: Env, s: Stack, commit: string): Promise<void> {
  const { name, branch } = STACKS[env]
  const kept = (s.Env ?? []).filter((e) => e.name !== 'BUILD_COMMIT')
  w.say(`Variables kept as they are: ${kept.map((e) => e.name).join(', ')}. BUILD_COMMIT is set to ${short(commit)}.`)
  w.say(`Redeploying ${name} from ${branch} (the image build runs every test; this takes a few minutes)...`)
  const started = w.now()
  const done = await w.api(
    'PUT',
    `/api/stacks/${s.Id}/git/redeploy?endpointId=${s.EndpointId}`,
    {
      env: [...kept, { name: 'BUILD_COMMIT', value: commit }],
      prune: false,
      pullImage: false,
      repositoryReferenceName: `refs/heads/${branch}`,
      repositoryAuthentication: false,
    },
    true,
  )
  // A request that outlives its patience may still finish on the server: /health decides.
  w.say(
    done === null ? 'Portainer did not answer in time; waiting for /health instead.' : `Portainer finished after ${Math.round((w.now() - started) / 1000)} s.`,
  )

  const after = await findStack(w, env)
  if (envKey((after.Env ?? []).filter((e) => e.name !== 'BUILD_COMMIT')) !== envKey(kept)) w.stop(`The variables of ${name} changed during the redeploy.`)
  if (varOf(after, 'BUILD_COMMIT') !== commit) w.stop(`${name} did not keep BUILD_COMMIT.`)

  const health = await healthReader(w, after)
  const deadline = w.now() + 15 * 60_000
  for (;;) {
    const h = await health()
    // A version from before APP_ENV names no environment; unset means play.
    if (h?.health.ok && h.health.commit === commit && (h.health.environment ?? 'play') === env) {
      w.say(`Deployed: ${env} reports ${short(commit)} and environment ${h.health.environment ?? 'play (this version does not say so itself)'} (${h.via}).`)
      return
    }
    if (w.now() > deadline)
      w.stop(`${env} still reports ${h ? `${short(h.health.commit)}, environment ${h.health.environment}` : 'nothing'} after 15 minutes, not ${short(commit)}.`)
    await w.wait(5000)
  }
}

/** npm run deploy:dev */
export async function deployDev(w: World, o: Options): Promise<void> {
  if (o.yes || o.force || o.rollback || o.commit) w.stop('deploy:dev always deploys the pushed main; its only option is --dry-run.')
  const problem = (message: string): void => (o.dryRun ? w.say(`(A deploy would stop here: ${message})`) : w.stop(message))
  const head = w.git('rev-parse', 'HEAD')
  if (w.git('status', '--porcelain')) problem('The working tree has uncommitted changes. Commit them and push first.')
  const branch = w.git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') problem(`HEAD is on ${branch}; dev follows main.`)
  const remote = w.git('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0] ?? ''
  if (remote !== head) problem(`origin's main is ${short(remote)}, HEAD is ${short(head)}. Push first: git push origin main`)

  const stack = await findStack(w, 'dev')
  const before = await (await healthReader(w, stack))()
  w.say(`dev: ${short(before?.health.commit)} to ${short(head)}`)
  if (before?.health.rooms) w.say(`${before.health.rooms} open ${before.health.rooms === 1 ? 'room' : 'rooms'} on dev will end.`)
  if (o.dryRun) {
    w.say('Dry run: nothing was changed.')
    return
  }
  await redeploy(w, 'dev', stack, head)
}

/** npm run deploy:play. Without --yes it only says what it would do. */
export async function deployPlay(w: World, o: Options): Promise<void> {
  w.git('fetch', '--quiet', 'origin')
  const play = await findStack(w, 'play')
  // A rollback must work even when dev does not: it is not asked at all.
  const devHealth = o.rollback ? null : ((await (await healthReader(w, await findStack(w, 'dev')))())?.health ?? null)
  const playHealth = (await (await healthReader(w, play))())?.health ?? null

  const release = w.git('ls-remote', 'origin', 'refs/heads/release').split(/\s+/)[0] || null
  const resolve = (c: string): string | null => {
    try {
      return w.git('rev-parse', '--verify', '--quiet', `${c}^{commit}`) || null
    } catch {
      return null
    }
  }
  const isAncestor = (a: string, b: string): boolean => {
    try {
      w.git('merge-base', '--is-ancestor', a, b)
      return true
    } catch {
      return false
    }
  }
  const wanted = o.commit ?? (o.rollback ? null : devCommit(devHealth))
  const target = wanted ? resolve(wanted) : null
  const plan = planPlay(
    {
      dirty: w.git('status', '--porcelain') !== '',
      dev: devHealth,
      play: playHealth,
      release,
      target,
      onMain: target !== null && isAncestor(target, 'origin/main'),
      forward: target !== null && release !== null && isAncestor(release, target),
      backward: target !== null && release !== null && target !== release && isAncestor(target, release),
    },
    o,
  )

  w.say(plan.line)
  if (plan.nothingToDo) {
    w.say('Play already runs this commit. Nothing to do.')
    return
  }
  if (target && release && plan.move) {
    const range = plan.move === 'rollback' ? `${target}..${release}` : `${release}..${target}`
    const list = w.git('log', '--oneline', '--no-decorate', range).split('\n').filter(Boolean)
    w.say(`${list.length} ${list.length === 1 ? 'commit' : 'commits'} ${plan.move === 'rollback' ? 'taken back' : 'new to play'}:`)
    for (const l of list.slice(0, 20)) w.say(`  ${l}`)
    if (list.length > 20) w.say(`  and ${list.length - 20} more`)
  }
  for (const n of plan.notes) w.say(`Note: ${n}`)
  const act = `${plan.move ? `move release ${plan.move === 'rollback' ? 'back ' : ''}to ${short(target)} and ` : ''}redeploy ${STACKS.play.name}`
  if (plan.refusals.length && target) w.say(`Would ${act}, if nothing stood in the way.`)
  if (plan.refusals.length) w.stop(`play stays as it is:\n${plan.refusals.map((r) => `  - ${r}`).join('\n')}`)
  if (!o.yes || o.dryRun) {
    w.say(`Would ${act}. Nothing was changed. Add --yes to go ahead.`)
    return
  }

  const to = target as string
  if (plan.move === 'forward') w.git('push', 'origin', `${to}:refs/heads/release`)
  // Going back rewrites the branch, and only from exactly where it was seen.
  else if (plan.move === 'rollback') w.git('push', `--force-with-lease=refs/heads/release:${release}`, 'origin', `${to}:refs/heads/release`)
  const now = w.git('ls-remote', 'origin', 'refs/heads/release').split(/\s+/)[0]
  if (now !== to) w.stop(`release is at ${short(now)}, not ${short(to)}. Play was not redeployed.`)
  w.say(`release is at ${short(to)}.`)
  await redeploy(w, 'play', play, to)
}
