/**
 * The rules of the two deploys, without git, Portainer or a network: what the command line asks for, and
 * whether play may move. scripts/deploy.ts gathers the facts and acts; scripts/deploy.test.ts holds
 * these rules to their word.
 */

export type Env = 'dev' | 'play'

/** The two stacks this repository deploys, and nothing else on the server. */
export const STACKS = {
  dev: { name: 'duncederby-dev', branch: 'main' },
  play: { name: 'duncederby-prototype', branch: 'release' },
} as const satisfies Record<Env, { name: string; branch: string }>

export interface Options {
  yes: boolean
  force: boolean
  rollback: boolean
  dryRun: boolean
  /** A commit named on the command line, as written. */
  commit: string | null
}

/**
 * Reads the command line. Every option may be written with or without its dashes ("yes" for "--yes"):
 * npm in PowerShell drops the "--" separator and then keeps known flags for itself. Anything not
 * understood is an error, never ignored.
 */
export function parseOptions(argv: readonly string[], npmEnv: Readonly<Record<string, string | undefined>> = {}): Options {
  const o: Options = { yes: false, force: false, rollback: false, dryRun: false, commit: null }
  for (const raw of argv) {
    const word = raw.replace(/^--/, '').toLowerCase()
    if (word === 'yes') o.yes = true
    else if (word === 'force') o.force = true
    else if (word === 'rollback') o.rollback = true
    else if (word === 'dry-run') o.dryRun = true
    else if (/^[0-9a-f]{7,40}$/.test(word) && o.commit === null) o.commit = word
    else throw new Error(`"${raw}" is not understood. Options: --yes, --force, --rollback <commit>, --dry-run, or one commit hash.`)
  }
  // npm took the flag for itself. Doing less is always safe; doing more needs the word itself.
  if (npmEnv.npm_config_dry_run === 'true') o.dryRun = true
  return o
}

/** Flags that npm swallowed and that would have allowed more; the command says how to write them instead. */
export function swallowedFlags(o: Options, npmEnv: Readonly<Record<string, string | undefined>>): string[] {
  return (['yes', 'force'] as const).filter((f) => !o[f] && npmEnv[`npm_config_${f}`] === 'true')
}

/** What a server says about itself on /health. */
export interface Health {
  ok: boolean
  commit: string
  /** null: a version from before APP_ENV. */
  environment: string | null
  /** Open rooms; null when the answer has no count. */
  rooms: number | null
}

export interface PlayFacts {
  /** The working tree has uncommitted changes. */
  dirty: boolean
  dev: Health | null
  play: Health | null
  /** Where origin's release is, or null when the branch is missing. */
  release: string | null
  /** The commit asked for, in full; null when the one named does not exist. */
  target: string | null
  onMain: boolean
  /** The target comes after release (or is the same commit). */
  forward: boolean
  /** The target comes before release. */
  backward: boolean
}

export interface PlayPlan {
  /** "play: cf79ea0 to 9371874" */
  line: string
  /** Why it must not go ahead; empty when it may. */
  refusals: string[]
  notes: string[]
  /** How release moves; null when it is already there. */
  move: 'forward' | 'rollback' | null
  /** Play already runs the target. */
  nothingToDo: boolean
}

/** A commit as its first seven characters; anything else as it is. */
export const short = (c: string | null | undefined): string => (c ? (/^[0-9a-f]{40}$/.test(c) ? c.slice(0, 7) : c) : 'nothing')

/** The commit dev vouches for right now: it answers, says it is dev, and knows its commit. */
export function devCommit(dev: Health | null): string | null {
  return dev?.ok && dev.environment === 'dev' && /^[0-9a-f]{40}$/.test(dev.commit) ? dev.commit : null
}

/** Whether play may move to the target, and everything that stands in the way. */
export function planPlay(f: PlayFacts, o: Options): PlayPlan {
  const running = f.play?.commit ?? f.release
  const line = `play: ${short(running)} to ${short(f.target)}`
  const refusals: string[] = []
  const notes: string[] = []
  const back = o.rollback
  if (f.dirty) refusals.push('The working tree has uncommitted changes. Commit or remove them first.')
  if (back && o.commit === null) refusals.push('--rollback needs the commit to go back to, named explicitly: --rollback <commit>.')
  if (f.release === null) refusals.push('The branch release does not exist on origin.')

  if (f.target === null) {
    if (!(back && o.commit === null))
      refusals.push(o.commit ? `There is no commit ${o.commit}.` : 'dev does not report a healthy commit, so there is nothing to move play to.')
  } else {
    if (!f.onMain) refusals.push(`${short(f.target)} is not on main.`)
    if (back) {
      if (f.release !== null && !f.backward) refusals.push(`${short(f.target)} is not behind release (${short(f.release)}): --rollback only goes back.`)
      else notes.push('A rollback does not ask dev: the commit is one release has already passed.')
    } else {
      const healthy = devCommit(f.dev)
      if (healthy !== f.target)
        refusals.push(
          `dev does not report ${short(f.target)} as healthy (${healthy ? `it reports ${short(healthy)}` : 'no healthy answer'}). Run npm run deploy:dev first.`,
        )
      if (f.release !== null && !f.forward)
        refusals.push(`${short(f.target)} is not ahead of release (${short(f.release)}): play never goes back without --rollback <commit>.`)
    }
  }

  const rooms = f.play === null ? null : f.play.rooms
  const asked = rooms === null ? 'Play does not say how many rooms are open' : `${rooms} ${rooms === 1 ? 'room is' : 'rooms are'} open on play and would end`
  if (rooms !== 0) {
    if (o.force) notes.push(`${asked}; going ahead because of --force.`)
    else refusals.push(`${asked}. Wait, or use --force.`)
  }

  const nothingToDo = f.target !== null && f.play?.commit === f.target && f.release === f.target
  const move = f.target === null || f.target === f.release ? null : back ? 'rollback' : 'forward'
  if (!nothingToDo && f.play && f.release && f.play.commit !== f.release)
    notes.push(`release is at ${short(f.release)}, but play runs ${short(f.play.commit)}: an earlier deploy did not finish.`)
  return { line, refusals, notes, move, nothingToDo }
}
