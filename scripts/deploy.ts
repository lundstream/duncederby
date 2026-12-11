/**
 * Redeploys this repository's existing Portainer stack and confirms the result.
 *
 *   npm run deploy               redeploy, then wait until /health reports the pushed commit
 *   npm run deploy -- --dry-run  every check, no redeploy
 *
 * - PORTAINER_URL and PORTAINER_TOKEN are read from the Windows user environment (elsewhere: the
 *   process environment), never from a file, and never printed. Nothing this script prints names
 *   the server: no address, host name, token, stack name or id.
 * - The commit to deploy is HEAD, and it must be pushed: origin's main is HEAD, the working tree clean.
 * - The stack is found by this repository's git URL (origin), exactly one; any other stack (another
 *   repository's) is never touched. It must build from main and have automatic updates off; this
 *   script never changes that setting and checks it again afterwards.
 * - The stack's environment variables are sent back as they are (names printed, never values), plus
 *   one this script manages: BUILD_COMMIT, set to the commit it deploys. Portainer's checkout has no
 *   .git folder, so the build argument is how the image learns its commit for /health. A non-empty
 *   ROUND_MS stops the deploy: it now overrides every game's round length.
 * - Then /health on the server's port (the endpoint's host and the stack's HOST_PORT), or on
 *   PUBLIC_URL, must report the pushed commit; the build runs every test first, so this takes minutes.
 */
import { execFileSync, spawnSync } from 'node:child_process'

const DRY = process.argv.includes('--dry-run')
const say = (line: string): void => console.log(line)

/** Fails with a message that never contains a secret value (every value read here is masked). */
class DeployError extends Error {}
const secrets: string[] = []
const mask = (s: string): string => secrets.reduce((t, v) => (v ? t.split(v).join('<hidden>') : t), s)
function stop(message: string): never {
  throw new DeployError(mask(message))
}

function userEnv(name: string): string {
  let value = ''
  if (process.platform === 'win32') {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Environment]::GetEnvironmentVariable('${name}', 'User')`], {
      encoding: 'utf8',
      windowsHide: true,
    })
    value = (r.stdout ?? '').trim()
  } else value = (process.env[name] ?? '').trim()
  if (!value) stop(`${name} is not set in the ${process.platform === 'win32' ? 'Windows user environment' : 'environment'}.`)
  return value
}

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** "https://github.com/owner/repo" from any form of a GitHub URL, lower case, without ".git". */
function repoKey(url: string): string {
  return url
    .trim()
    .replace(/^git@github\.com:/i, 'https://github.com/')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

interface Stack {
  Id: number
  Name: string
  EndpointId: number
  Env: Array<{ name: string; value: string }> | null
  GitConfig: { URL: string; ReferenceName: string; ConfigFilePath?: string; Authentication?: unknown } | null
  AutoUpdate: { Interval?: string; Webhook?: string; ForceUpdate?: boolean } | null
}

async function main(): Promise<void> {
  const portainer = userEnv('PORTAINER_URL').replace(/\/+$/, '')
  const token = userEnv('PORTAINER_TOKEN')
  secrets.push(portainer, token, new URL(portainer).host, new URL(portainer).hostname)

  // The commit: HEAD, clean and pushed.
  const head = git('rev-parse', 'HEAD')
  // A dry run only reports what a deploy would stop on here.
  const problem = (message: string): void => {
    if (DRY) say(`(A deploy would stop here: ${message})`)
    else stop(message)
  }
  if (git('status', '--porcelain')) problem('The working tree has uncommitted changes: commit them (and push) first.')
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') problem(`HEAD is on ${branch}: the stack deploys main.`)
  const remote = git('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0] ?? ''
  if (remote !== head) problem(`origin's main is ${remote.slice(0, 7) || 'missing'}, HEAD is ${head.slice(0, 7)}: push first (git push origin main).`)
  else say(`Commit ${head.slice(0, 7)} is pushed to origin/main.`)

  const api = async <T>(method: string, path: string, body?: unknown, timeoutMs = 60_000): Promise<T> => {
    let res: Response
    try {
      res = await fetch(`${portainer}${path}`, {
        method,
        headers: { 'X-API-Key': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e) {
      stop(`Portainer did not answer (${(e as Error).name}).`)
    }
    const text = await res.text()
    if (!res.ok) {
      let message = ''
      try {
        message = String((JSON.parse(text) as { message?: unknown }).message ?? '')
      } catch {
        // Not JSON.
      }
      stop(`Portainer refused ${method} (${res.status})${message ? `: ${message}` : ''}.`)
    }
    return (text ? JSON.parse(text) : null) as T
  }

  // This repository's stack, by its git URL.
  const mine = repoKey(git('remote', 'get-url', 'origin'))
  const stacks = await api<Stack[]>('GET', '/api/stacks')
  const matches = stacks.filter((s) => s.GitConfig && repoKey(s.GitConfig.URL) === mine)
  if (matches.length !== 1) stop(`Expected exactly one stack built from this repository, found ${matches.length}.`)
  const stack = matches[0] as Stack
  secrets.push(stack.Name, ...(stack.Env ?? []).map((e) => e.value).filter((v) => v.length >= 4))
  const ref = stack.GitConfig?.ReferenceName ?? ''
  if (ref !== 'refs/heads/main') stop(`The stack builds ${ref || 'an unknown reference'}, not refs/heads/main.`)
  const auto = stack.AutoUpdate
  if (auto && (auto.Interval || auto.Webhook)) stop('The stack has automatic updates on; this deploy expects them off and does not change them.')
  say("Found this repository's stack: builds main, automatic updates off.")

  // Every variable as it is, except BUILD_COMMIT, the one this script manages.
  const env = (stack.Env ?? []).filter((e) => e.name !== 'BUILD_COMMIT')
  say(`Environment variables kept as they are: ${env.map((e) => e.name).join(', ') || 'none'}; BUILD_COMMIT set to the deployed commit.`)
  const sent = [...env, { name: 'BUILD_COMMIT', value: head }]
  const roundMs = env.find((e) => e.name === 'ROUND_MS')?.value ?? ''
  if (roundMs.trim()) stop("ROUND_MS is set on the stack. It now overrides every game's round length; clear it on the stack first.")

  // Where /health answers: the server's port on the endpoint's host, then PUBLIC_URL.
  const endpoint = await api<{ URL?: string; PublicURL?: string }>('GET', `/api/endpoints/${stack.EndpointId}`)
  const hostOf = (u: string | undefined): string | null => {
    if (!u || u.startsWith('unix:') || u.startsWith('npipe:')) return null
    try {
      return new URL(u.includes('://') ? u : `tcp://${u}`).hostname || null
    } catch {
      return null
    }
  }
  const host = hostOf(endpoint.PublicURL) ?? hostOf(endpoint.URL) ?? new URL(portainer).hostname
  secrets.push(host)
  const port = env.find((e) => e.name === 'HOST_PORT')?.value || '8090'
  const publicUrl = (env.find((e) => e.name === 'PUBLIC_URL')?.value ?? '').replace(/\/+$/, '')
  if (publicUrl) secrets.push(publicUrl, new URL(publicUrl).host)
  const bases = [`http://${host}:${port}`, ...(publicUrl ? [publicUrl] : [])]
  const health = async (): Promise<{ via: string; commit: string } | null> => {
    for (const [i, b] of bases.entries()) {
      try {
        const r = await fetch(`${b}/health`, { signal: AbortSignal.timeout(5000), headers: { 'Cache-Control': 'no-store' } })
        const j = (await r.json()) as { commit?: unknown }
        // An older build answers without a commit.
        if (r.ok) return { via: i === 0 ? 'the server port' : 'PUBLIC_URL', commit: typeof j.commit === 'string' ? j.commit : 'no commit (an older build)' }
      } catch {
        // Not answering (yet): the next address, or the next try.
      }
    }
    return null
  }
  const before = await health()
  say(`Before: /health (${before?.via ?? 'no answer'}) reports ${before ? short(before.commit) : 'nothing'}.`)
  if (DRY) {
    say('Dry run: no redeploy.')
    return
  }

  // Redeploy from git with the same environment; Portainer builds the image (every test runs first).
  say('Redeploying (Portainer pulls main and builds the image; this takes a few minutes)...')
  const started = Date.now()
  try {
    await api(
      'PUT',
      `/api/stacks/${stack.Id}/git/redeploy?endpointId=${stack.EndpointId}`,
      { env: sent, prune: false, pullImage: false, repositoryReferenceName: ref, repositoryAuthentication: false },
      15 * 60_000,
    )
    say(`Portainer finished the redeploy after ${Math.round((Date.now() - started) / 1000)} s.`)
  } catch (e) {
    // A request that outlives its timeout may still finish on the server: /health decides.
    if (!(e instanceof DeployError) || !/did not answer/.test(e.message)) throw e
    say('Portainer did not answer in time; waiting for /health instead.')
  }

  const after = await api<Stack>('GET', `/api/stacks/${stack.Id}`)
  if (after.AutoUpdate && (after.AutoUpdate.Interval || after.AutoUpdate.Webhook))
    stop('Automatic updates are on after the redeploy: turn them off on the stack.')
  const kept = (after.Env ?? []).filter((e) => e.name !== 'BUILD_COMMIT')
  if (envKey(kept) !== envKey(env)) stop('The stack environment changed during the redeploy.')
  if ((after.Env ?? []).find((e) => e.name === 'BUILD_COMMIT')?.value !== head) stop('The stack did not keep BUILD_COMMIT.')
  say('The stack still has its environment and automatic updates off.')

  const deadline = Date.now() + 15 * 60_000
  for (;;) {
    const h = await health()
    if (h && h.commit === head) {
      say(`Deployed: /health (${h.via}) reports ${head.slice(0, 7)}, the pushed commit.`)
      return
    }
    if (Date.now() > deadline) stop(`/health still reports ${h ? short(h.commit) : 'nothing'} after 15 minutes, not ${head.slice(0, 7)}.`)
    await new Promise((r) => setTimeout(r, 5000))
  }
}

/** A commit hash as its first seven characters; anything else as it is. */
const short = (c: string): string => (/^[0-9a-f]{40}$/.test(c) ? c.slice(0, 7) : c)

/** The environment as a comparable string, whatever the order Portainer returns it in. */
const envKey = (env: ReadonlyArray<{ name: string; value: string }>): string =>
  JSON.stringify([...env].map((e) => [e.name, e.value]).sort((a, b) => (a[0] as string).localeCompare(b[0] as string)))

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof DeployError ? `Deploy stopped: ${e.message}` : `Deploy failed: ${mask(String((e as Error)?.message ?? e))}`)
    process.exit(1)
  },
)
