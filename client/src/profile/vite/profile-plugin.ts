/**
 * Vite plugin for the graphic profile.
 *
 * - `virtual:profile/tokens.css`: palettes and type scale as CSS custom properties, generated from
 *   palettes.ts and fonts.ts on every build, so CSS and TypeScript cannot drift apart.
 * - A blocking boot script, served as a same-origin file, that applies ?palette= before first
 *   paint, plus the default data-palette and data-font attributes on <html>.
 * - favicon.ico and apple-touch-icon.png, generated from the sprites in the default palette.
 * - `%THEME_COLOR%` in HTML is replaced with the default palette's background.
 *
 * Adapted from the landing repository: no replacement-PNG overrides (the cast sprites are built
 * by scripts/build-sprites.ts), no social image, no %SITE_URL%.
 */
import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { DEFAULT_FONT, DEFAULT_PALETTE } from '@duncederby/shared/profile/defaults.ts'
import { PALETTES } from '@duncederby/shared/profile/palettes.ts'
import { buildBootScript, buildTokensCss } from '../tokens.ts'
import { buildBrandImages } from './brand-images.ts'

const TOKENS_ID = 'virtual:profile/tokens.css'
const RESOLVED_TOKENS_ID = `\0${TOKENS_ID}`

const shortHash = (text: string | Uint8Array): string => createHash('sha256').update(text).digest('hex').slice(0, 10)

export function profilePlugin(): Plugin {
  const boot = buildBootScript()
  const bootPath = `assets/profile-boot-${shortHash(boot)}.js`

  return {
    name: 'duncederby-profile',

    resolveId(id) {
      if (id === TOKENS_ID) return RESOLVED_TOKENS_ID
      return null
    },

    load(id) {
      if (id === RESOLVED_TOKENS_ID) return buildTokensCss()
      return null
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (path === `/${bootPath}`) {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          res.end(boot)
          return
        }
        const name = path.replace(/^\//, '')
        const image = buildBrandImages().find((b) => b.fileName === name)
        if (image) {
          res.setHeader('Content-Type', image.contentType)
          res.end(image.data)
          return
        }
        next()
      })
    },

    generateBundle() {
      this.emitFile({ type: 'asset', fileName: bootPath, source: boot })
      for (const image of buildBrandImages()) this.emitFile({ type: 'asset', fileName: image.fileName, source: image.data })
    },

    transformIndexHtml: {
      // 'post': inject after Vite's own HTML pass, which would otherwise try to bundle the classic script.
      order: 'post',
      handler(html) {
        const withAttrs = html
          .replace(/<html lang="en">/, `<html lang="en" data-palette="${DEFAULT_PALETTE}" data-font="${DEFAULT_FONT}">`)
          .replaceAll('%THEME_COLOR%', PALETTES[DEFAULT_PALETTE].colors.bg)
        return {
          html: withAttrs,
          tags: [{ tag: 'script', attrs: { src: `/${bootPath}` }, injectTo: 'head-prepend' }],
        }
      },
    },
  }
}
