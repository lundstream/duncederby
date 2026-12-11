/**
 * Scaffolds a working minimal game: `games/<id>/` from the template in scripts/new-game/template/
 * (a hidden number from 1 to 9, closest guess wins; solo steps, rooms in both formats, a bot and its
 * own tests). It writes nothing outside that folder: the foundation finds the game by its folder.
 *
 *   npm run new-game -- <id> [--title "Your Title"]
 *
 * The id is lower case letters, digits and dashes, starting with a letter; the title defaults to the
 * id in words ("odd-one-out" gives "Odd One Out"). In PowerShell npm drops the "--" and the flag
 * names: `npm run new-game odd-one-out "Odd One Out"` works there (id first, then the title).
 * See docs/adding-a-game.md for what to change next.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const TEMPLATE = join(ROOT, 'scripts', 'new-game', 'template')
const USAGE = 'Usage: npm run new-game -- <id> [--title "Your Title"]  (id: lower case letters, digits and dashes, starting with a letter)'

export const ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
/** Titles go into TypeScript strings and comments as they are: no quotes or backslashes. */
const TITLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ,.!?&:-]{0,39}$/

/** "odd-one-out" gives "Odd One Out". */
export function titleOf(id: string): string {
  return id
    .split('-')
    .filter(Boolean)
    .map((w) => (w[0] as string).toUpperCase() + w.slice(1))
    .join(' ')
}

/** Writes `games/<id>/` under `root` from the template; returns the files written, relative to root. */
export function scaffold(root: string, id: string, title: string): string[] {
  const dir = join(root, 'games', id)
  if (existsSync(dir)) throw new Error(`games/${id} exists already. Choose another id.`)
  mkdirSync(dir, { recursive: true })
  const written: string[] = []
  for (const name of readdirSync(TEMPLATE)
    .filter((f) => f.endsWith('.tmpl'))
    .sort()) {
    const out = name.slice(0, -'.tmpl'.length)
    const body = readFileSync(join(TEMPLATE, name), 'utf8').replaceAll('__ID__', id).replaceAll('__TITLE__', title).replaceAll('__CLASS__', `g-${id}`)
    writeFileSync(join(dir, out), body)
    written.push(`games/${id}/${out}`)
  }
  return written
}

function parse(argv: string[]): { id: string; title: string } {
  const positional: string[] = []
  let title: string | null = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string
    if (a === '--title') {
      const v = argv[++i]
      if (v === undefined) throw new Error(`--title needs a value. ${USAGE}`)
      title = v
    } else if (a.startsWith('--')) throw new Error(`Unknown flag ${a}. ${USAGE}`)
    else positional.push(a)
  }
  const id = positional[0] ?? ''
  if (title === null) title = positional[1] ?? titleOf(id)
  if (positional.length > 2) throw new Error(`Too many arguments. ${USAGE}`)
  if (!ID_PATTERN.test(id) || id.length > 40) throw new Error(`"${id}" is not a game id. ${USAGE}`)
  if (!TITLE_PATTERN.test(title)) throw new Error('A title is 1 to 40 letters, digits, spaces and , . ! ? & : -, starting with a letter or digit.')
  return { id, title }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    const { id, title } = parse(process.argv.slice(2))
    const files = scaffold(ROOT, id, title)
    console.log(`Created ${title} in games/${id}/:`)
    for (const f of files) console.log(`  ${f}`)
    console.log('')
    console.log('Next:')
    console.log(`  npm test -- games/${id}      its own tests`)
    console.log('  npm run build                type check, and build the client with the new game')
    console.log('  npm start, then open /try    try it solo or in a room with test bots (admin token)')
    console.log('A server with a data folder shows a new game only after you tick "Visible to everyone" on /try.')
    console.log('What to change next: docs/adding-a-game.md')
  } catch (e) {
    console.error((e as Error).message)
    process.exit(2)
  }
}
