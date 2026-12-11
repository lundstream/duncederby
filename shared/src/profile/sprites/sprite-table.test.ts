import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { withSpriteTable } from './sprite-table.ts'

describe('docs/graphic-profile.md sprite table', () => {
  it('lists every manifest sprite with its current size', () => {
    // Regenerate with: node --experimental-strip-types scripts/write-sprite-table.ts
    const doc = readFileSync(new URL('../../../../docs/graphic-profile.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(doc).toBe(withSpriteTable(doc))
  })
})
