/**
 * The three candidate pixel fonts and the type scale.
 *
 * A pixel font is only crisp when one font pixel lands on a whole number of CSS pixels, so every
 * size here is a whole multiple of the font's native size (the size at which one font pixel is
 * one CSS pixel). Line heights are whole numbers of font pixels for the same reason. Only weight
 * 400 is loaded and `font-synthesis: none` is set, because synthetic bold smears pixel glyphs.
 *
 * Native sizes were measured from the outlines (unitsPerEm divided by the glyph grid):
 *   Press Start 2P  1000 / 125 = 8 px
 *   Silkscreen      1000 / 125 = 8 px (a few counters have 5-unit notches, 0.04 px at 8 px)
 *   Jersey 10       1400 /  75 = 18.667 px (56/3)
 * Pixelify Sans was measured too and rejected: its "pixels" alternate between 101 and 80 font
 * units, so no size renders it crisp. See decisions.md.
 */

export const FONT_IDS = ['press-start-2p', 'silkscreen', 'jersey-10'] as const
export type FontId = (typeof FONT_IDS)[number]

export const TYPE_STEPS = ['small', 'body', 'lead', 'h3', 'h2', 'h1', 'display'] as const
export type TypeStep = (typeof TYPE_STEPS)[number]

/** Multiple of the native size below and above the wide breakpoint, and line height in font pixels. */
export interface StepSpec {
  narrow: number
  wide: number
  line: number
}

export interface FontLicense {
  spdx: 'OFL-1.1'
  copyright: string
  source: string
  /** How the license was verified. */
  verified: string
}

export interface FontDef {
  id: FontId
  name: string
  /** CSS font-family name as registered by @fontsource. */
  family: string
  /** Size in CSS px at which one font pixel is one CSS pixel. */
  nativePx: number
  /** Human-readable native size. */
  nativeLabel: string
  /** Cap height in font pixels. */
  capHeight: number
  /** Line height in font pixels for text drawn on a pixel stage at 1x. */
  stageLine: number
  character: string
  license: FontLicense
  steps: Record<TypeStep, StepSpec>
}

/** Viewport width in CSS px from which the `wide` multiples apply. */
export const WIDE_BREAKPOINT = 720

const VERIFIED = 'SPDX id in the @fontsource package.json and metadata.json, and the full OFL 1.1 text in the package LICENSE file (checked 2026-12-04).'

export const FONTS: Record<FontId, FontDef> = {
  'press-start-2p': {
    id: 'press-start-2p',
    name: 'Press Start 2P',
    family: 'Press Start 2P',
    nativePx: 8,
    nativeLabel: '8 px',
    capHeight: 7,
    stageLine: 10,
    character: 'Heavy monospaced arcade capitals on an 8x8 grid. Loud and unmistakable, wide on small screens.',
    license: {
      spdx: 'OFL-1.1',
      copyright: 'Copyright 2012 The Press Start 2P Project Authors (cody@zone38.net), with Reserved Font Name "Press Start 2P"',
      source: '@fontsource/press-start-2p (Google Fonts)',
      verified: VERIFIED,
    },
    steps: {
      small: { narrow: 2, wide: 2, line: 12 },
      body: { narrow: 2, wide: 2, line: 12 },
      lead: { narrow: 2, wide: 3, line: 12 },
      h3: { narrow: 2, wide: 3, line: 11 },
      h2: { narrow: 3, wide: 4, line: 11 },
      h1: { narrow: 3, wide: 5, line: 11 },
      display: { narrow: 4, wide: 6, line: 10 },
    },
  },
  silkscreen: {
    id: 'silkscreen',
    name: 'Silkscreen',
    family: 'Silkscreen',
    nativePx: 8,
    nativeLabel: '8 px',
    capHeight: 5,
    stageLine: 9,
    character: 'Small, light capitals (lower case is drawn as small capitals). Calm and tidy, smallest on a stage.',
    license: {
      spdx: 'OFL-1.1',
      copyright: 'Copyright 2001 The Silkscreen Project Authors (https://github.com/googlefonts/silkscreen)',
      source: '@fontsource/silkscreen (Google Fonts)',
      verified: VERIFIED,
    },
    steps: {
      small: { narrow: 2, wide: 2, line: 12 },
      body: { narrow: 2, wide: 2, line: 12 },
      lead: { narrow: 2, wide: 3, line: 12 },
      h3: { narrow: 3, wide: 3, line: 10 },
      h2: { narrow: 3, wide: 4, line: 10 },
      h1: { narrow: 4, wide: 6, line: 10 },
      display: { narrow: 6, wide: 8, line: 10 },
    },
  },
  'jersey-10': {
    id: 'jersey-10',
    name: 'Jersey 10',
    family: 'Jersey 10',
    nativePx: 56 / 3,
    nativeLabel: '18.667 px (56/3)',
    capHeight: 10,
    stageLine: 18,
    character: 'Condensed sports-jersey letters with real lower case. Easiest to read in running text.',
    license: {
      spdx: 'OFL-1.1',
      copyright: 'Copyright 2023 The Soft Type Project Authors (https://github.com/scfried/soft-type-jersey)',
      source: '@fontsource/jersey-10 (Google Fonts)',
      verified: VERIFIED,
    },
    steps: {
      small: { narrow: 1, wide: 1, line: 24 },
      body: { narrow: 1, wide: 1, line: 25 },
      lead: { narrow: 1, wide: 2, line: 24 },
      h3: { narrow: 1, wide: 2, line: 20 },
      h2: { narrow: 2, wide: 3, line: 20 },
      h1: { narrow: 2, wide: 3, line: 19 },
      display: { narrow: 3, wide: 4, line: 19 },
    },
  },
}

export function isFontId(value: unknown): value is FontId {
  return typeof value === 'string' && (FONT_IDS as readonly string[]).includes(value)
}

/** Font size and line height in CSS px for a step. */
export function stepSize(font: FontDef, step: TypeStep, wide: boolean): { size: number; line: number; multiple: number } {
  const spec = font.steps[step]
  const multiple = wide ? spec.wide : spec.narrow
  return { size: font.nativePx * multiple, line: spec.line * multiple, multiple }
}

/** CSS `font` shorthand for drawing text on a canvas at the native size. */
export function canvasFont(font: FontDef): string {
  return `${formatPx(font.nativePx)} "${font.family}"`
}

/** Pixel values with at most four decimals, without trailing zeros. */
export function formatPx(value: number): string {
  return `${Number(value.toFixed(4))}px`
}
