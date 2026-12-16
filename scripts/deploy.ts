/**
 * The two deploys (README, "Deploy"):
 *
 *   npm run deploy:dev    duncederby-dev from the pushed main
 *   npm run deploy:play   duncederby-prototype: moves the branch release to the commit dev reports
 *                         as healthy, and redeploys; only with --yes
 *   npm run deploy        the same as deploy:dev
 *
 * PORTAINER_URL and PORTAINER_TOKEN are read from the Windows user environment (elsewhere: the process
 * environment), never from a file, and never printed. No message names the server, a host port or a
 * token. The rules are in lib/deploy-rules.ts, the steps in lib/deploy-run.ts; this file only connects
 * them to git, Portainer and the network.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { type Health, type Options, parseOptions, swallowedFlags } from './lib/deploy-rules.ts'
import { deployDev, deployPlay, type World } from './lib/deploy-run.ts'

/** A stop with a reason, not a fault in this script. */
class DeployError extends Error {}

const hidden = new Set<string>()
const mask = (s: string): string => [...hidden].sort((a, b) => b.length - a.length).reduce((t, v) => t.split(v).join('<hidden>'), s)
const hide = (value: string): void => {
  if (value.length >= 4) hidden.add(value)
}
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

function realWorld(): World {
  const portainer = userEnv('PORTAINER_URL').replace(/\/+$/, '')
  const token = userEnv('PORTAINER_TOKEN')
  for (const v of [portainer, token, new URL(portainer).host, new URL(portainer).hostname]) hide(v)
  return {
    portainerHost: new URL(portainer).hostname,
    hide,
    stop,
    say: (line) => console.log(line),
    now: () => Date.now(),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    git: (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
    async api<T>(method: string, path: string, body?: unknown, slow = false): Promise<T | null> {
      let res: Response
      try {
        res = await fetch(`${portainer}${path}`, {
          method,
          headers: { 'X-API-Key': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(slow ? 15 * 60_000 : 60_000),
        })
      } catch (e) {
        if (slow) return null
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
      return (text ? JSON.parse(text) : {}) as T
    },
    async health(base: string): Promise<Health | null> {
      try {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000), headers: { 'Cache-Control': 'no-store' } })
        const j = (await r.json()) as { status?: unknown; commit?: unknown; environment?: unknown; rooms?: unknown }
        return {
          ok: r.ok && j.status === 'ok',
          commit: typeof j.commit === 'string' ? j.commit : 'unknown',
          environment: typeof j.environment === 'string' ? j.environment : null,
          rooms: typeof j.rooms === 'number' ? j.rooms : null,
        }
      } catch {
        return null
      }
    },
  }
}

async function main(): Promise<void> {
  const [which, ...rest] = process.argv.slice(2)
  if (which !== 'dev' && which !== 'play' && which !== 'alias') stop('Use npm run deploy:dev or npm run deploy:play.')
  let o: Options
  try {
    o = parseOptions(rest, process.env)
  } catch (e) {
    stop((e as Error).message)
  }
  if (which === 'alias') console.log('npm run deploy is npm run deploy:dev. Play moves with npm run deploy:play.')
  for (const f of swallowedFlags(o, process.env))
    console.log(`npm kept --${f} for itself. In PowerShell write it without dashes: npm run deploy:${which === 'alias' ? 'dev' : which} ${f}`)
  const w = realWorld()
  await (which === 'play' ? deployPlay(w, o) : deployDev(w, o))
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof DeployError ? `Stopped: ${e.message}` : `Failed: ${mask(String((e as Error)?.message ?? e))}`)
    process.exit(1)
  },
)
