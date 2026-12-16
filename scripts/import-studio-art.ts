/**
 * Imports the approved painted masters for the Party studio, offline:
 *
 *   node --experimental-strip-types --no-warnings scripts/import-studio-art.ts <folder with the master PNGs>
 *
 * The folder is given on the command line and never written anywhere. For each master this
 * round uses, the script crops or scales it to the size the 1920 x 1080 shot needs (never larger
 * than the master), encodes a WebP with alpha in a headless browser (the repository's own CDP
 * driver; no image package), writes it to client/src/studio/art/, and records the master's base
 * name, SHA-256, the output size and bytes in client/src/studio/art/manifest.json.
 *
 * AVIF: no encoder is available without installing one (the browser's canvas cannot write AVIF,
 * and the repository has no image package), so only WebP is produced. Builds, tests and games never
 * run this script and never need the masters: the derivatives are committed.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
// @ts-expect-error: the CDP driver is plain JavaScript without types
import { launch } from './lib/cdp.mjs'

const OUT = fileURLToPath(new URL('../client/src/studio/art/', import.meta.url))

interface Job {
  /** The master's base name (without .png). */
  name: string
  /** Crop of the master in master pixels, or null for the whole picture. */
  crop: { x: number; y: number; w: number; h: number } | null
  /** Output width; the height keeps the aspect ratio. Never above the master's (cropped) width. */
  width: number
  /** WebP quality 0..1. */
  quality: number
}

/**
 * The sizes the shot uses at 1920 x 1080 (client/src/studio/shot.ts). The studio is wider than
 * 16:9: the crop is centred on the board and keeps windows on both sides; at 809 rows it is shown
 * larger than its master, so it is kept at the master's own resolution. The gavel uses the Judge's
 * scale, so its grip stays registered with his hand.
 */
const JUDGE_W = 640
const JOBS: Job[] = [
  { name: 'studio', crop: { x: 251, y: 0, w: 1438, h: 809 }, width: 1438, quality: 0.8 },
  { name: 'foreground', crop: null, width: 1920, quality: 0.8 },
  { name: 'presenter-smug', crop: null, width: 560, quality: 0.82 },
  { name: 'presenter-nervous', crop: null, width: 560, quality: 0.82 },
  { name: 'judge-unimpressed', crop: null, width: JUDGE_W, quality: 0.82 },
  { name: 'judge-raised', crop: null, width: JUDGE_W, quality: 0.82 },
  { name: 'gavel', crop: null, width: Math.round((330 * JUDGE_W) / 1254), quality: 0.85 },
  { name: 'cap-d', crop: null, width: 160, quality: 0.85 },
  { name: 'logo', crop: null, width: 470, quality: 0.85 },
]

const dir = process.argv[2]
if (!dir || !fs.existsSync(dir)) {
  console.error('Give the folder with the master PNGs: node --experimental-strip-types scripts/import-studio-art.ts <folder>')
  process.exit(2)
}
fs.mkdirSync(OUT, { recursive: true })

const page = await launch({ width: 400, height: 300 })
const manifest: Record<string, unknown> = {}
try {
  for (const job of JOBS) {
    const bytes = fs.readFileSync(path.join(dir, `${job.name}.png`))
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const png = PNG.sync.read(bytes)
    const crop = job.crop ?? { x: 0, y: 0, w: png.width, h: png.height }
    if (crop.x + crop.w > png.width || crop.y + crop.h > png.height) throw new Error(`${job.name}: the crop leaves the picture`)
    const width = Math.min(job.width, crop.w)
    const height = Math.round((crop.h * width) / crop.w)
    const alpha = png.data.some((v, i) => i % 4 === 3 && v < 255)
    const result = (await page.evaluate(`(async () => {
      const bin = atob(${JSON.stringify(bytes.toString('base64'))})
      const buf = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
      const opts = { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }
      const master = await createImageBitmap(new Blob([buf], { type: 'image/png' }), opts)
      const sized = await createImageBitmap(master, ${crop.x}, ${crop.y}, ${crop.w}, ${crop.h}, { ...opts, resizeWidth: ${width}, resizeHeight: ${height}, resizeQuality: 'high' })
      const c = document.createElement('canvas')
      c.width = ${width}
      c.height = ${height}
      const ctx = c.getContext('2d')
      ctx.drawImage(sized, 0, 0)
      const blob = await new Promise((res) => c.toBlob(res, 'image/webp', ${job.quality}))
      if (!blob || blob.type !== 'image/webp') throw new Error('no WebP encoder')
      // Read the WebP back: it must decode to the same size, with alpha where the master has it.
      const back = await createImageBitmap(blob)
      const t = document.createElement('canvas')
      t.width = back.width
      t.height = back.height
      const tc = t.getContext('2d')
      tc.drawImage(back, 0, 0)
      const d = tc.getImageData(0, 0, t.width, t.height).data
      let clear = 0
      for (let i = 3; i < d.length; i += 4) if (d[i] === 0) clear++
      const out = new Uint8Array(await blob.arrayBuffer())
      let s = ''
      for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000))
      return JSON.stringify({ webp: btoa(s), w: back.width, h: back.height, clear })
    })()`)) as string
    const r = JSON.parse(result) as { webp: string; w: number; h: number; clear: number }
    if (r.w !== width || r.h !== height) throw new Error(`${job.name}: decoded ${r.w} x ${r.h}, expected ${width} x ${height}`)
    if (alpha && r.clear === 0) throw new Error(`${job.name}: the master has alpha but the WebP has no clear pixel`)
    const webp = Buffer.from(r.webp, 'base64')
    fs.writeFileSync(path.join(OUT, `${job.name}.webp`), webp)
    manifest[job.name] = {
      master: { sha256, width: png.width, height: png.height, alpha },
      crop: job.crop,
      webp: { width, height, bytes: webp.length, quality: job.quality, clearPixels: r.clear },
    }
    console.log(`${job.name}: ${png.width} x ${png.height} -> ${width} x ${height}, ${webp.length} bytes${alpha ? `, alpha (${r.clear} clear pixels)` : ''}`)
  }
} finally {
  await page.close()
}
const total = Object.values(manifest).reduce((n: number, m) => n + (m as { webp: { bytes: number } }).webp.bytes, 0)
fs.writeFileSync(
  path.join(OUT, 'manifest.json'),
  `${JSON.stringify({ note: 'Written by scripts/import-studio-art.ts. AVIF: no encoder available, WebP only.', totalBytes: total, assets: manifest }, null, 2)}\n`,
)
console.log(`total ${total} bytes`)
