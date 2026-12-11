/**
 * Runtime palette and font switching. The active look is two attributes on <html>:
 * data-palette and data-font. ?palette= and ?font= in the URL select them (applied before first
 * paint by the boot script); nothing is ever stored in cookies or localStorage.
 */
import { DEFAULT_FONT, DEFAULT_PALETTE } from '@duncederby/shared/profile/defaults.ts'
import { FONTS, isFontId, type FontDef, type FontId } from '@duncederby/shared/profile/fonts.ts'
import { PALETTES, isPaletteId, type Palette, type PaletteId } from '@duncederby/shared/profile/palettes.ts'

export interface Theme {
  palette: PaletteId
  font: FontId
}

const root = (): HTMLElement => document.documentElement

export function currentTheme(): Theme {
  const p = root().dataset.palette
  const f = root().dataset.font
  return { palette: isPaletteId(p) ? p : DEFAULT_PALETTE, font: isFontId(f) ? f : DEFAULT_FONT }
}

export function currentPalette(): Palette {
  return PALETTES[currentTheme().palette]
}

export function currentFont(): FontDef {
  return FONTS[currentTheme().font]
}

/** Reads ?palette= and ?font=; unknown values are ignored. */
export function themeFromSearch(search: string): Partial<Theme> {
  const q = new URLSearchParams(search)
  const out: Partial<Theme> = {}
  const p = q.get('palette')
  const f = q.get('font')
  if (isPaletteId(p)) out.palette = p
  if (isFontId(f)) out.font = f
  return out
}

/** Query string that reproduces a theme; defaults are left out so plain URLs stay plain. */
export function themeSearch(theme: Theme, base = ''): string {
  const q = new URLSearchParams(base)
  q.delete('palette')
  q.delete('font')
  if (theme.palette !== DEFAULT_PALETTE) q.set('palette', theme.palette)
  if (theme.font !== DEFAULT_FONT) q.set('font', theme.font)
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Applies a theme to <html>; with `updateUrl` the address bar follows, so the look can be shared. */
export function applyTheme(change: Partial<Theme>, options: { updateUrl?: boolean } = {}): Theme {
  const next = { ...currentTheme(), ...change }
  root().dataset.palette = next.palette
  root().dataset.font = next.font
  syncThemeColorMeta(next)
  if (options.updateUrl) {
    const url = `${location.pathname}${themeSearch(next, location.search)}${location.hash}`
    history.replaceState(history.state, '', url)
  }
  return next
}

/** Makes the browser chrome color follow the page background. */
function syncThemeColorMeta(theme: Theme): void {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  meta.content = PALETTES[theme.palette].colors.bg
}

/** Calls `listener` whenever data-palette or data-font changes. Returns an unsubscribe function. */
export function onThemeChange(listener: (theme: Theme) => void): () => void {
  const observer = new MutationObserver(() => listener(currentTheme()))
  observer.observe(root(), { attributes: true, attributeFilter: ['data-palette', 'data-font'] })
  return () => observer.disconnect()
}

/** Call once at start-up: normalizes the attributes and the theme-color meta. */
export function initTheme(): Theme {
  return applyTheme(themeFromSearch(location.search))
}

/** Resolves once the active font can be drawn on a canvas. */
export async function fontReady(font: FontDef = currentFont()): Promise<void> {
  if (!('fonts' in document)) return
  try {
    await document.fonts.load(`${font.nativePx}px "${font.family}"`, 'Aa0/')
  } catch {
    // A missing font only affects canvas text; the page stays usable with the fallback.
  }
}
