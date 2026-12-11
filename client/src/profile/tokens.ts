/**
 * Builds the design-token stylesheet from palettes.ts and fonts.ts. The Vite plugin serves it as
 * the virtual module `virtual:profile/tokens.css`, so the CSS can never drift from the TypeScript.
 *
 * Output:
 *   :root[data-palette="<id>"] { --c-<role>: #hex; --c-<alias>: var(--c-<role>); color-scheme }
 *   :root[data-font="<id>"]    { --font-family; --fs-<step>; --lh-<step> } (+ wide breakpoint)
 * The defaults are also applied to plain :root, so the page has colors before any attribute is set.
 */
import { DEFAULT_FONT, DEFAULT_PALETTE } from '@duncederby/shared/profile/defaults.ts'
import { FONT_IDS, FONTS, TYPE_STEPS, WIDE_BREAKPOINT, formatPx, stepSize, type FontDef } from '@duncederby/shared/profile/fonts.ts'
import { ALIASES, PALETTE_IDS, PALETTES, ROLES, type Palette } from '@duncederby/shared/profile/palettes.ts'

/** The UI pixel unit. Borders, shadows and spacing of the UI primitives are multiples of it. */
export const UI_UNIT_PX = 2

function paletteBlock(p: Palette): string {
  const lines = [`  color-scheme: ${p.colorScheme};`]
  for (const role of ROLES) lines.push(`  --c-${role}: ${p.colors[role]};`)
  for (const alias of ALIASES) lines.push(`  --c-${alias}: var(--c-${p.aliases[alias]});`)
  return lines.join('\n')
}

function fontBlock(f: FontDef, wide: boolean): string {
  const lines: string[] = []
  if (!wide) {
    lines.push(`  --font-family: "${f.family}", monospace;`)
    lines.push(`  --font-native: ${formatPx(f.nativePx)};`)
  }
  for (const step of TYPE_STEPS) {
    const s = stepSize(f, step, wide)
    lines.push(`  --fs-${step}: ${formatPx(s.size)};`)
    lines.push(`  --lh-${step}: ${formatPx(s.line)};`)
  }
  return lines.join('\n')
}

export function buildTokensCss(): string {
  const out: string[] = ['/* Generated from src/profile/palettes.ts and fonts.ts. Do not edit. */']
  out.push(`:root {\n  --u: ${UI_UNIT_PX}px;\n}`)
  for (const id of PALETTE_IDS) {
    const selector = id === DEFAULT_PALETTE ? `:root,\n:root[data-palette="${id}"]` : `:root[data-palette="${id}"]`
    out.push(`${selector} {\n${paletteBlock(PALETTES[id])}\n}`)
  }
  for (const id of FONT_IDS) {
    const selector = id === DEFAULT_FONT ? `:root,\n:root[data-font="${id}"]` : `:root[data-font="${id}"]`
    out.push(`${selector} {\n${fontBlock(FONTS[id], false)}\n}`)
  }
  const wide: string[] = []
  for (const id of FONT_IDS) {
    const selector = id === DEFAULT_FONT ? `  :root,\n  :root[data-font="${id}"]` : `  :root[data-font="${id}"]`
    wide.push(`${selector} {\n${fontBlock(FONTS[id], true).replace(/^/gm, '  ')}\n  }`)
  }
  out.push(`@media (min-width: ${WIDE_BREAKPOINT}px) {\n${wide.join('\n')}\n}`)
  return `${out.join('\n\n')}\n`
}

/**
 * The tiny blocking script that runs before first paint and applies ?palette= and ?font= from the
 * URL, so a shared link never flashes the default look. It is served as a same-origin file because
 * the Content-Security-Policy forbids inline scripts.
 */
export function buildBootScript(): string {
  const palettes = JSON.stringify(PALETTE_IDS)
  const fonts = JSON.stringify(FONT_IDS)
  return `/* Generated from src/profile/tokens.ts. Applies ?palette= and ?font= before first paint. */
(function () {
  try {
    var q = new URLSearchParams(location.search), d = document.documentElement;
    var p = q.get('palette'), f = q.get('font');
    if (p && ${palettes}.indexOf(p) >= 0) d.setAttribute('data-palette', p);
    if (f && ${fonts}.indexOf(f) >= 0) d.setAttribute('data-font', f);
  } catch (e) {}
})();
`
}
