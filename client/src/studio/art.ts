/**
 * The painted studio's art: the committed WebP derivatives (scripts/import-studio-art.ts) and one
 * loader. The set is fixed: every eligible TV page asks for all of it, whatever happens in the
 * room, so no request can depend on a result. Nothing here runs unless the stage page asks for it,
 * and this module is only reached through a dynamic import from that page.
 */
import manifest from './art/manifest.json'

/** Every picture in the set, by its master's base name. */
export const ART_NAMES = ['studio', 'foreground', 'presenter-smug', 'presenter-nervous', 'judge-unimpressed', 'judge-raised', 'gavel', 'cap-d', 'logo'] as const
export type ArtName = (typeof ART_NAMES)[number]

/** Vite turns each `new URL(..., import.meta.url)` into the file's hashed address in the build. */
const URLS: Record<ArtName, string> = {
  studio: new URL('./art/studio.webp', import.meta.url).href,
  foreground: new URL('./art/foreground.webp', import.meta.url).href,
  'presenter-smug': new URL('./art/presenter-smug.webp', import.meta.url).href,
  'presenter-nervous': new URL('./art/presenter-nervous.webp', import.meta.url).href,
  'judge-unimpressed': new URL('./art/judge-unimpressed.webp', import.meta.url).href,
  'judge-raised': new URL('./art/judge-raised.webp', import.meta.url).href,
  gavel: new URL('./art/gavel.webp', import.meta.url).href,
  'cap-d': new URL('./art/cap-d.webp', import.meta.url).href,
  logo: new URL('./art/logo.webp', import.meta.url).href,
}

interface ManifestEntry {
  master: { width: number; height: number }
  crop: { x: number; y: number; w: number; h: number } | null
  webp: { width: number; height: number }
}

/** A decoded picture and how its pixels relate to its master's. */
export interface ArtImage {
  image: HTMLImageElement
  /** The master's size (registration coordinates are in master pixels). */
  master: { width: number; height: number }
  /** The derivative's pixels per master pixel. */
  scale: number
}

export type StudioArt = Record<ArtName, ArtImage>

const assets = (manifest as unknown as { assets: Record<ArtName, ManifestEntry> }).assets

function loadOne(name: ArtName): Promise<ArtImage> {
  const entry = assets[name]
  const img = new Image()
  img.decoding = 'async'
  img.src = URLS[name]
  // decode() resolves once the picture can be drawn without a pause; a missing or broken file rejects.
  return img.decode().then(() => {
    const srcW = entry.crop ? entry.crop.w : entry.master.width
    return { image: img, master: { width: entry.master.width, height: entry.master.height }, scale: entry.webp.width / srcW }
  })
}

let pending: Promise<StudioArt | null> | null = null

/**
 * Loads and decodes the whole set once; resolves with null if any picture fails (the stage then
 * stays on the pixel renderer). Never rejects.
 */
export function loadStudioArt(): Promise<StudioArt | null> {
  if (!pending) {
    pending = Promise.all(ART_NAMES.map((n) => loadOne(n).then((a) => [n, a] as const)))
      .then((list) => Object.fromEntries(list) as StudioArt)
      .catch(() => null)
  }
  return pending
}
