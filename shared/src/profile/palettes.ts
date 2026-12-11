/**
 * The three candidate palettes. Exactly 16 colors each, every palette defines the same 16 roles.
 *
 * Everything that is drawn (CSS, canvas, generated images) uses these colors only. Code refers to
 * roles (`cake`, `outline`) or to aliases (`on-primary`), never to hex values, so switching the
 * palette is one attribute on the root element: `<html data-palette="party-paper">`.
 *
 * docs/graphic-profile.md lists the same values; a unit test keeps the two in sync.
 */

export const ROLES = [
  'bg',
  'surface',
  'outline',
  'ink',
  'muted',
  'primary',
  'secondary',
  'accent',
  'success',
  'danger',
  'cake',
  'cake-shade',
  'frosting',
  'plate',
  'paper',
  'paper-shade',
] as const
export type Role = (typeof ROLES)[number]

/** What each role is for. Shown in the style guide and the docs. */
export const ROLE_INFO: Record<Role, string> = {
  bg: 'Page background',
  surface: 'Panels and the game stage',
  outline: 'Darkest color: sprite outlines, borders, hard shadows',
  ink: 'Main text',
  muted: 'Secondary text, inactive things',
  primary: 'Main action, the host',
  secondary: 'Second action color, the chat',
  accent: 'Highlights and party color',
  success: 'Good results, berry leaves',
  danger: 'Bad results, the ROTTED stamp, berries and jam',
  cake: 'Sponge on a cut face, shaded side of piped blobs',
  'cake-shade': 'Cake crust, the edge of the scored area and of every piece',
  frosting: 'Frosting decorations, the brain cell',
  plate: 'Plate and scale metal',
  paper: 'Dunce cap paper',
  'paper-shade': 'Dunce cap shadow side',
}

/**
 * Semantic aliases. Each palette maps every alias to one of its 16 roles, so pairings such as
 * "text on a primary button" can differ per palette without adding colors.
 */
export const ALIASES = [
  'text',
  'text-muted',
  'border',
  'stage',
  'focus',
  'on-primary',
  'on-secondary',
  'on-accent',
  'on-success',
  'on-danger',
  'icing',
  'piping',
] as const
export type Alias = (typeof ALIASES)[number]

export const ALIAS_INFO: Record<Alias, string> = {
  text: 'Body text',
  'text-muted': 'Secondary text',
  border: 'Borders of buttons, panels and badges',
  stage: 'Background of the game stage',
  focus: 'Keyboard focus ring',
  'on-primary': 'Text on a primary fill',
  'on-secondary': 'Text on a secondary fill',
  'on-accent': 'Text on an accent fill',
  'on-success': 'Text on a success fill',
  'on-danger': 'Text on a danger fill (the ROTTED stamp)',
  icing: "The cake's top: pale buttercream (pink in Party Paper, whose paper is the blue cap)",
  piping: "Piped blobs along a stretch of the cake's edge",
}

export const PALETTE_IDS = ['chalkboard', 'party-paper', 'arcade-night'] as const
export type PaletteId = (typeof PALETTE_IDS)[number]

export interface Palette {
  id: PaletteId
  name: string
  character: string
  colorScheme: 'light' | 'dark'
  colors: Record<Role, string>
  aliases: Record<Alias, Role>
}

export const PALETTES: Record<PaletteId, Palette> = {
  chalkboard: {
    id: 'chalkboard',
    name: 'Chalkboard',
    character: 'Dark classroom greens and slate, chalk white, soft chalk colors, cream paper and one strong red.',
    colorScheme: 'dark',
    colors: {
      bg: '#1b3227',
      surface: '#2a4a3a',
      outline: '#0b1511',
      ink: '#f3f1e7',
      muted: '#a8c4b3',
      primary: '#f6d55c',
      secondary: '#8ec4ec',
      accent: '#c9a6f2',
      success: '#8edb8c',
      danger: '#cc2a20',
      cake: '#d89a52',
      'cake-shade': '#7e4625',
      frosting: '#f8bcd5',
      plate: '#d0dadb',
      paper: '#eedcae',
      'paper-shade': '#b39c6a',
    },
    aliases: {
      text: 'ink',
      'text-muted': 'muted',
      border: 'outline',
      stage: 'surface',
      focus: 'primary',
      'on-primary': 'outline',
      'on-secondary': 'outline',
      'on-accent': 'outline',
      'on-success': 'outline',
      'on-danger': 'ink',
      icing: 'paper',
      piping: 'primary',
    },
  },
  'party-paper': {
    id: 'party-paper',
    name: 'Party Paper',
    character: 'Warm cream background, white cards, saturated party colors and dark ink outlines.',
    colorScheme: 'light',
    colors: {
      bg: '#f9e9c8',
      surface: '#ffffff',
      outline: '#1e1226',
      ink: '#3b2851',
      muted: '#6d5a72',
      primary: '#ff6a3d',
      secondary: '#4f93f8',
      accent: '#ffc928',
      success: '#38b46c',
      danger: '#d61f48',
      cake: '#e2a050',
      'cake-shade': '#8e4b26',
      frosting: '#ffbcdc',
      plate: '#d9cdef',
      paper: '#c4e6f6',
      'paper-shade': '#7fa9d2',
    },
    aliases: {
      text: 'ink',
      'text-muted': 'muted',
      border: 'outline',
      stage: 'surface',
      focus: 'outline',
      'on-primary': 'outline',
      'on-secondary': 'outline',
      'on-accent': 'outline',
      'on-success': 'outline',
      'on-danger': 'surface',
      icing: 'frosting',
      piping: 'accent',
    },
  },
  'arcade-night': {
    id: 'arcade-night',
    name: 'Arcade Night',
    character: 'Deep navy and purple with a few bright highlights: yellow, violet, cyan, green and a hot red.',
    colorScheme: 'dark',
    colors: {
      bg: '#0f0c25',
      surface: '#221a4b',
      outline: '#04030d',
      ink: '#f1eeff',
      muted: '#a69ddb',
      primary: '#ffd23f',
      secondary: '#b48cff',
      accent: '#33e1ed',
      success: '#6cf08a',
      danger: '#ff4d5e',
      cake: '#e39352',
      'cake-shade': '#8a3a29',
      frosting: '#ffb8e3',
      plate: '#c4c9ee',
      paper: '#fff2d2',
      'paper-shade': '#7f6fb8',
    },
    aliases: {
      text: 'ink',
      'text-muted': 'muted',
      border: 'outline',
      stage: 'surface',
      focus: 'accent',
      'on-primary': 'outline',
      'on-secondary': 'outline',
      'on-accent': 'outline',
      'on-success': 'outline',
      'on-danger': 'outline',
      icing: 'paper',
      piping: 'primary',
    },
  },
}

export type ColorName = Role | Alias

export function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === 'string' && (PALETTE_IDS as readonly string[]).includes(value)
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

/** The role a role-or-alias stands for in a given palette. */
export function resolveRole(palette: Palette, name: ColorName): Role {
  return isRole(name) ? name : palette.aliases[name]
}

/** The hex value of a role or alias in a given palette. */
export function resolveColor(palette: Palette, name: ColorName): string {
  return palette.colors[resolveRole(palette, name)]
}

/** Index of each role. Sprites store role indices, so they recolor with the palette. */
export const ROLE_INDEX: Record<Role, number> = Object.fromEntries(ROLES.map((r, i) => [r, i])) as Record<Role, number>
