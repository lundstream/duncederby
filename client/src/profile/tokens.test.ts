import { describe, expect, it } from 'vitest'
import { DEFAULT_FONT, DEFAULT_PALETTE } from '@duncederby/shared/profile/defaults.ts'
import { FONT_IDS } from '@duncederby/shared/profile/fonts.ts'
import { PALETTE_IDS, PALETTES, ROLES } from '@duncederby/shared/profile/palettes.ts'
import { buildBootScript, buildTokensCss } from './tokens.ts'

describe('buildTokensCss', () => {
  const css = buildTokensCss()

  it('defines every role of every palette inside that palette block only', () => {
    for (const id of PALETTE_IDS) {
      const open = css.indexOf(`:root[data-palette="${id}"] {`)
      expect(open).toBeGreaterThanOrEqual(0)
      const block = css.slice(open, css.indexOf('}', open))
      for (const role of ROLES) expect(block).toContain(`--c-${role}: ${PALETTES[id].colors[role]};`)
    }
  })

  it('contains no color literal that is not a palette color', () => {
    const allowed = new Set(PALETTE_IDS.flatMap((id) => Object.values(PALETTES[id].colors)))
    const literals = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []
    expect(literals.length).toBe(PALETTE_IDS.length * ROLES.length)
    for (const hex of literals) expect(allowed.has(hex)).toBe(true)
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\(/)
  })

  it('applies the defaults to plain :root as well', () => {
    expect(css).toContain(`:root,\n:root[data-palette="${DEFAULT_PALETTE}"]`)
    expect(css).toContain(`:root,\n:root[data-font="${DEFAULT_FONT}"]`)
  })
})

describe('buildBootScript', () => {
  it('knows every palette and font id', () => {
    const js = buildBootScript()
    for (const id of [...PALETTE_IDS, ...FONT_IDS]) expect(js).toContain(`"${id}"`)
  })
})
