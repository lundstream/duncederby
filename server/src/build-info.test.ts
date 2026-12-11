/** The commit /health reports: build.json first, then the repository's .git files, else "unknown". */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildCommit, commitFromGit } from './build-info.ts'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'dd-build-info-'))
  dirs.push(root)
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), body)
  }
  return root
}

describe('the build commit', () => {
  it('follows HEAD to a loose ref, to packed refs, or takes a detached HEAD', () => {
    expect(commitFromGit(repo({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${A}\n` }))).toBe(A)
    expect(commitFromGit(repo({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/packed-refs': `# pack-refs\n${B} refs/heads/main\n` }))).toBe(B)
    expect(commitFromGit(repo({ '.git/HEAD': `${A}\n` }))).toBe(A)
    expect(commitFromGit(repo({ '.git/HEAD': 'ref: refs/heads/gone\n' }))).toBeNull()
    expect(commitFromGit(repo({ 'README.md': 'no git here' }))).toBeNull()
  })

  it('prefers build.json, then .git, else says unknown', () => {
    expect(buildCommit(repo({ 'build.json': JSON.stringify({ commit: B }), '.git/HEAD': `${A}\n` }))).toBe(B)
    expect(buildCommit(repo({ 'build.json': '{ broken', '.git/HEAD': `${A}\n` }))).toBe(A)
    expect(buildCommit(repo({ 'build.json': JSON.stringify({ commit: 'unknown' }) }))).toBe('unknown')
    expect(buildCommit(repo({}))).toBe('unknown')
  })
})
