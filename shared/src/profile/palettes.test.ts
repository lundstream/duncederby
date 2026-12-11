import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrastRatio, oklabDistance } from './color.ts'
import { ALIASES, PALETTE_IDS, PALETTES, ROLES, resolveColor, type ColorName, type Palette } from './palettes.ts'

const AA_TEXT = 4.5
const AA_UI = 3

/** Every foreground/background pairing the UI and the stage actually use, with its minimum. */
const TEXT_PAIRS: Array<[ColorName, ColorName]> = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'stage'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['text-muted', 'stage'],
  ['on-primary', 'primary'],
  ['on-secondary', 'secondary'],
  ['on-accent', 'accent'],
  ['on-success', 'success'],
  ['on-danger', 'danger'],
]

/** Colors that touch in the art. They must stay apart after video compression. */
const NEIGHBORS: Array<[ColorName, ColorName, number]> = [
  ['cake-shade', 'plate', 3], // the edge of the scored area: must be unmistakable
  ['cake', 'cake-shade', 2],
  ['paper', 'paper-shade', 1.5],
  ['frosting', 'cake', 1.25],
  ['icing', 'cake-shade', 3], // crust around the iced top
  ['danger', 'icing', 2.5], // the berries on the icing
]

/** Neighbors in the art that differ in hue more than in lightness: OKLab distance instead. */
const HUE_NEIGHBORS: Array<[ColorName, ColorName, number]> = [
  ['piping', 'icing', 0.08], // piped blobs on the icing
  ['cake', 'icing', 0.15], // shaded side of a blob, sponge under the icing cap
  ['danger', 'cake', 0.14], // jam between sponge layers
]

const MIN_OKLAB_DISTANCE = 0.06

describe.each(PALETTE_IDS.map((id) => [id, PALETTES[id]] as [string, Palette]))('palette %s', (_id, p) => {
  it('has exactly 16 distinct #rrggbb colors, one per role', () => {
    expect(Object.keys(p.colors).sort()).toEqual([...ROLES].sort())
    for (const hex of Object.values(p.colors)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(Object.values(p.colors)).size).toBe(16)
  })

  it('maps every alias to one of its roles', () => {
    expect(Object.keys(p.aliases).sort()).toEqual([...ALIASES].sort())
    for (const role of Object.values(p.aliases)) expect(ROLES).toContain(role)
  })

  it.each(TEXT_PAIRS)('meets WCAG AA for %s on %s', (fg, bg) => {
    expect(contrastRatio(resolveColor(p, fg), resolveColor(p, bg))).toBeGreaterThanOrEqual(AA_TEXT)
  })

  it('has a focus ring with 3:1 against every background it can sit on', () => {
    for (const bg of ['bg', 'surface', 'stage'] as const) {
      expect(contrastRatio(resolveColor(p, 'focus'), resolveColor(p, bg))).toBeGreaterThanOrEqual(AA_UI)
    }
  })

  it('draws buttons whose fill or border has 3:1 against the page and panels', () => {
    for (const bg of ['bg', 'surface'] as const) {
      const fill = contrastRatio(p.colors.primary, p.colors[bg])
      const border = contrastRatio(resolveColor(p, 'border'), p.colors[bg])
      expect(Math.max(fill, border)).toBeGreaterThanOrEqual(AA_UI)
    }
  })

  it.each(NEIGHBORS)('keeps %s and %s apart (contrast >= %s)', (a, b, min) => {
    expect(contrastRatio(resolveColor(p, a), resolveColor(p, b))).toBeGreaterThanOrEqual(min)
  })

  it.each(HUE_NEIGHBORS)('keeps %s and %s apart (OKLab distance >= %s)', (a, b, min) => {
    expect(oklabDistance(resolveColor(p, a), resolveColor(p, b))).toBeGreaterThanOrEqual(min)
  })

  it(`keeps every pair of colors at least ${MIN_OKLAB_DISTANCE} apart in OKLab`, () => {
    const hexes = ROLES.map((r) => [r, p.colors[r]] as const)
    for (let i = 0; i < hexes.length; i++) {
      for (let j = i + 1; j < hexes.length; j++) {
        const [ra, a] = hexes[i] as readonly [string, string]
        const [rb, b] = hexes[j] as readonly [string, string]
        expect(oklabDistance(a, b), `${ra} vs ${rb}`).toBeGreaterThanOrEqual(MIN_OKLAB_DISTANCE)
      }
    }
  })
})

describe('docs/graphic-profile.md', () => {
  const doc = readFileSync(new URL('../../../docs/graphic-profile.md', import.meta.url), 'utf8')

  it.each(PALETTE_IDS)('lists every role and hex value of %s', (id) => {
    const p = PALETTES[id]
    const start = doc.indexOf(`### ${p.name}`)
    expect(start, `section "### ${p.name}"`).toBeGreaterThanOrEqual(0)
    const end = doc.indexOf('\n### ', start + 4)
    const section = doc.slice(start, end === -1 ? undefined : end)
    for (const role of ROLES) {
      expect(section, `${p.name} ${role}`).toContain(`| \`${role}\` | \`${p.colors[role]}\` |`)
    }
  })
})
