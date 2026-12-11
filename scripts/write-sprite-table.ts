// Regenerates the sprite table in docs/graphic-profile.md from the asset manifest.
//   node --experimental-strip-types scripts/write-sprite-table.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { withSpriteTable } from '../shared/src/profile/sprites/sprite-table.ts'

const file = new URL('../docs/graphic-profile.md', import.meta.url)
const doc = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const next = withSpriteTable(doc)
if (next === doc) console.log('docs/graphic-profile.md: sprite table already current')
else {
  writeFileSync(file, next)
  console.log('docs/graphic-profile.md: sprite table updated')
}
