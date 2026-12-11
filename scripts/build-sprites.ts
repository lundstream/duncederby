/**
 * Converts the cast's reference PNGs (docs/reference/sprites/) into role-grid sprites in
 * shared/src/profile/sprites/art/cast.generated.ts, which the asset manifest imports.
 *
 *   npm run sprites            convert; fails if any pixel is not an exact Chalkboard color
 *   npm run sprites -- --check also fail if the committed file differs from the PNGs
 *
 * docs/reference/ is not in git or in the Docker image. Without it (a fresh clone, the image
 * build) the committed generated file is used as it is, and this script says so.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { CAST_SOURCES, castGrid, castModuleSource } from './lib/cast-png.ts'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs') as typeof import('pngjs')

const root = fileURLToPath(new URL('..', import.meta.url))
const refDir = `${root}docs/reference/sprites/`
const outFile = `${root}shared/src/profile/sprites/art/cast.generated.ts`
const check = process.argv.includes('--check')

const missing = CAST_SOURCES.filter((s) => !existsSync(refDir + s.file))
if (missing.length === CAST_SOURCES.length) {
  if (!existsSync(outFile)) {
    console.error(`sprites: no reference PNGs in docs/reference/sprites/ and no ${outFile}. Cannot build the cast.`)
    process.exit(1)
  }
  console.log('sprites: docs/reference/sprites/ is not here; using the committed cast.generated.ts')
  process.exit(0)
}
if (missing.length > 0) {
  console.error(`sprites: missing ${missing.map((s) => s.file).join(', ')} in docs/reference/sprites/`)
  process.exit(1)
}

const grids = []
let failed = false
for (const source of CAST_SOURCES) {
  try {
    const png = PNG.sync.read(readFileSync(refDir + source.file))
    grids.push({ source, grid: castGrid(source, png) })
  } catch (e) {
    console.error(`sprites: ${(e as Error).message}`)
    failed = true
  }
}
if (failed) process.exit(1)

const next = castModuleSource(grids)
const current = existsSync(outFile) ? readFileSync(outFile, 'utf8').replace(/\r\n/g, '\n') : ''
if (current === next) {
  console.log(`sprites: ${grids.length} cast sprites checked, every pixel a Chalkboard color; cast.generated.ts is current`)
} else if (check) {
  console.error('sprites: cast.generated.ts does not match the reference PNGs. Run npm run sprites.')
  process.exit(1)
} else {
  writeFileSync(outFile, next)
  console.log(`sprites: ${grids.length} cast sprites checked, every pixel a Chalkboard color; wrote cast.generated.ts`)
}
