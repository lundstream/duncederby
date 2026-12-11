/**
 * The commit the server was built from, for `/health`.
 *
 * The Docker build writes `build.json` (scripts/write-build-info.ts) from the repository's `.git`
 * files that the build context lets through (HEAD and the refs, see .dockerignore), or from the
 * BUILD_COMMIT build argument. A local run reads `.git` at start. Neither: "unknown". Git itself is
 * not needed: HEAD and the refs are plain files.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const BUILD_INFO_FILE = 'build.json'

const HASH = /^[0-9a-f]{40}$/

/** The commit HEAD points at in the repository at `root`, or null. */
export function commitFromGit(root: string): string | null {
  let git = join(root, '.git')
  try {
    // A worktree or a submodule: `.git` is a file naming the real folder.
    if (existsSync(git) && statSync(git).isFile()) {
      const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(git, 'utf8'))
      if (!m) return null
      git = resolve(root, (m[1] as string).trim())
    }
    const head = readFileSync(join(git, 'HEAD'), 'utf8').trim()
    if (HASH.test(head)) return head
    const ref = /^ref:\s*(\S+)$/.exec(head)?.[1]
    if (!ref || ref.includes('..')) return null
    const loose = join(git, ref)
    if (existsSync(loose)) {
      const v = readFileSync(loose, 'utf8').trim()
      return HASH.test(v) ? v : null
    }
    const packed = join(git, 'packed-refs')
    if (existsSync(packed)) {
      for (const line of readFileSync(packed, 'utf8').split('\n')) {
        const [hash, name] = line.trim().split(' ')
        if (name === ref && hash && HASH.test(hash)) return hash
      }
    }
  } catch {
    // Unreadable: no commit.
  }
  return null
}

/** The commit for `/health`: build.json at `root`, else the repository's .git, else "unknown". */
export function buildCommit(root: string): string {
  const file = join(root, BUILD_INFO_FILE)
  if (existsSync(file)) {
    try {
      const c = (JSON.parse(readFileSync(file, 'utf8')) as { commit?: unknown }).commit
      if (typeof c === 'string' && HASH.test(c)) return c
    } catch {
      // A broken file: fall through.
    }
  }
  return commitFromGit(root) ?? 'unknown'
}
