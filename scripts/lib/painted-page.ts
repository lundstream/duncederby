/**
 * The painted Party stage itself in a real browser, fed with views instead of a socket: Vite's dev server
 * hands the page the repository's own modules and the committed art, and every frame is drawn by the
 * same `PartyStudio.draw` the TV calls. What is written on the canvas is recorded as text next to the
 * picture, so a check can read the board as well as look at it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './cdp.mjs'
import type { ReleasedView } from './party-fixtures.ts'

const root = fileURLToPath(new URL('../../client/', import.meta.url))
const games = fileURLToPath(new URL('../../games/', import.meta.url))
  .replace(/\\/g, '/')
  .replace(/^\//, '')

export interface Frame {
  /** What the screen reader is given. */
  said: string
  /** Every piece of text drawn, in order. */
  texts: string[]
  /** A digest of all pixels. */
  digest: string
  settledAtMs: number
}

export interface PaintedPage {
  page: { evaluate<T = string>(expr: string): Promise<T>; errors: string[]; goto(url: string): Promise<void> }
  url: string
  /** Draws one view at an age and a viewport size; saves the picture when a file is given. */
  draw(view: ReleasedView, ageMs: number, o?: { w?: number; h?: number; reduced?: boolean; file?: string }): Promise<Frame>
  close(): Promise<void>
}

export async function openPaintedPage(): Promise<PaintedPage> {
  const server = await createServer({
    root,
    configFile: fileURLToPath(new URL('../../client/vite.config.ts', import.meta.url)),
    configLoader: 'native',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 5199, strictPort: false },
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0] ?? ''
  const page = await launch({ width: 800, height: 600 })
  await page.goto(`${url}specimen`)
  await page.evaluate(`(async () => {
    const [studio, art, theme, stage, client] = await Promise.all([
      import('/src/studio/party-studio.ts'), import('/src/studio/art.ts'), import('/src/profile/theme.ts'), import('/src/profile/pixel-stage.ts'),
      import('/@fs/${games}half-baked/client.ts'),
    ])
    await theme.fontReady()
    const painted = new studio.PartyStudio(await art.loadStudioArt())
    const hook = await client.default.studio()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const texts = []
    // The game draws in a layer of its own: every canvas is listened to, and only while a frame is drawn.
    const fillText = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (s, ...rest) { texts.push(String(s)); return fillText.call(this, s, ...rest) }
    window.__draw = async (view, ageMs, w, h, reduced, picture) => {
      const choice = stage.chooseScale({ width: 320, height: 180, availableWidth: w, availableHeight: h, devicePixelRatio: 1 })
      canvas.width = choice.backingWidth
      canvas.height = choice.backingHeight
      texts.length = 0
      const said = painted.draw(ctx, choice, { ...view, revealAge: ageMs, game: client.default }, hook, reduced)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
      return JSON.stringify({ said, texts: [...texts], settledAtMs: painted.settledAtMs, digest: [...hash].map((b) => b.toString(16).padStart(2, '0')).join(''), png: picture ? canvas.toDataURL('image/png').split(',')[1] : null })
    }
    return ''
  })()`)
  return {
    page,
    url,
    async draw(view, ageMs, o = {}) {
      const out = JSON.parse(
        await page.evaluate(`window.__draw(${JSON.stringify(view)}, ${ageMs}, ${o.w ?? 1920}, ${o.h ?? 1080}, ${o.reduced === true}, ${o.file !== undefined})`),
      ) as Frame & { png: string | null }
      if (o.file && out.png) {
        fs.mkdirSync(path.dirname(o.file), { recursive: true })
        fs.writeFileSync(o.file, Buffer.from(out.png, 'base64'))
      }
      return { said: out.said, texts: out.texts, digest: out.digest, settledAtMs: out.settledAtMs }
    },
    async close() {
      await page.close()
      await server.close()
    },
  }
}
