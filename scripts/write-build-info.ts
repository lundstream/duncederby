/**
 * Writes build.json with the commit the build is made from (the Docker build runs it): the
 * repository's HEAD from its .git files, or the BUILD_COMMIT build argument when there is no .git.
 * The server reports it on /health (server/src/build-info.ts).
 *
 *   node --experimental-strip-types scripts/write-build-info.ts
 */
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILD_INFO_FILE, commitFromGit } from '../server/src/build-info.ts'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const fromArg = (process.env.BUILD_COMMIT ?? '').trim()
const commit = commitFromGit(ROOT) ?? (/^[0-9a-f]{40}$/.test(fromArg) ? fromArg : 'unknown')
writeFileSync(join(ROOT, BUILD_INFO_FILE), `${JSON.stringify({ commit })}\n`)
console.log(`build.json: commit ${commit}`)
