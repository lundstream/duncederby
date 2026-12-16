/**
 * The painted cake's rendered pixels, in a real browser canvas:
 *
 *   npm run verify:painted
 *
 * Vite's dev server hands the page the repository's own modules, so what is measured is the code
 * the Party TV runs. For several cakes, at the cell sizes of 1280 x 720, 1366 x 768 and
 * 1920 x 1080 at device pixel ratios 1 and 2:
 * - the fully decorated cake is drawn on a transparent canvas; every pixel must be fully opaque
 *   (cake) or fully clear, and the opaque pixels on each side of a boundary, divided by the cell's
 *   area, must be exactly what `splitAt` counts;
 * - the reveal is drawn with known cuts, and the gold line and the players' dashes must be centred on
 *   their boundaries to the pixel.
 *
 * Then the whole painted reveal, drawn by the real studio from synthetic released rounds
 * (lib/party-fixtures.ts: rare shapes, never a socket run), at every beat and long after it: what is
 * written on the board, what a screen reader is given, and that a settled picture stays. The pictures
 * go to .verify/fixtures/. The browser and the server are this script's own and are closed by their handles.
 */
import { fileURLToPath } from 'node:url'
import { checkFixtures } from './lib/painted-fixtures.ts'
import { openPaintedPage } from './lib/painted-page.ts'

const games = fileURLToPath(new URL('../games/half-baked/', import.meta.url)).replace(/\\/g, '/')
const painted = await openPaintedPage()
const page = painted.page
let failed = 0
try {
  const results = JSON.parse(
    await page.evaluate(`(async () => {
      const at = (f) => import('/@fs/${games.replace(/^\//, '')}' + f)
      const [cakes, painted, geometry, studio, reveal] = await Promise.all(['cake.ts', 'painted-cake.ts', 'painted-geometry.ts', 'studio.ts', 'painted-reveal.ts'].map(at))
      const out = []
      const note = (ok, name, detail) => out.push({ ok, name, detail })
      const spiky = (() => {
        const w = 30, h = 24, m = new Uint8Array(w * h)
        for (let y = 8; y < 16; y++) for (let x = 8; x < 21; x++) m[y * w + x] = 1
        for (let x = 1; x < 8; x++) m[11 * w + x] = 1
        for (let x = 21; x < 29; x++) m[9 * w + x] = 1
        for (let y = 2; y < 8; y++) m[y * w + 12] = 1
        return cakes.cakeFromMask(7, m, w, h)
      })()
      const list = [1, 2, 3, 2846959161, 2830181542, 2813403923].map((s) => ['seed ' + s, cakes.generateCake(s)]).concat([['thin protrusions', spiky]])
      for (const [name, cake] of list) {
        for (const cell of [4, 6, 8, 12]) {
          const c = document.createElement('canvas')
          c.width = cake.width * cell + 40
          c.height = cake.height * cell + 40
          const ctx = c.getContext('2d', { willReadFrequently: true })
          const t = geometry.cakeTransform(cake, c.width / 2, c.height / 2, cell)
          painted.drawEdible(ctx, cake, t)
          const d = ctx.getImageData(0, 0, c.width, c.height).data
          let partial = 0
          const columns = new Int32Array(c.width)
          for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
            const a = d[(y * c.width + x) * 4 + 3]
            if (a === 255) columns[x]++
            else if (a !== 0) partial++
          }
          const best = cakes.bestCut(cake).cut
          let bad = []
          for (const b of new Set([0, 1, 5, best - 1, best, best + 1, Math.floor(cake.width / 2), cake.width - 2, cake.width - 1, cake.width])) {
            const line = geometry.boundaryX(t, b)
            let left = 0, right = 0
            columns.forEach((n, x) => (x < line ? (left += n) : (right += n)))
            const s = cakes.splitAt(cake, b)
            if (left !== s.left * cell * cell || right !== s.right * cell * cell) bad.push(b + ': ' + left / cell / cell + '/' + right / cell / cell + ' drawn, ' + s.left + '/' + s.right + ' scored')
          }
          note(partial === 0 && bad.length === 0, name + ', ' + cell + ' px cells: rendered coverage equals splitAt at 10 boundaries, no half-covered pixel', partial + ' partial pixels; ' + (bad.join('; ') || 'all equal'))
        }
      }
      // The lines of a reveal while nobody is named and the best one is there (800 to 1600 ms), measured on the canvas.
      for (const [w, h, cell] of [[1280, 720, 4], [1920, 1080, 6], [2560, 1440, 8], [3840, 2160, 12]]) {
        const cake = cakes.generateCake(2846959161)
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        const ctx = c.getContext('2d', { willReadFrequently: true })
        const u = w / 1920
        const r = (x, y, ww, hh) => ({ x: Math.round(x * u), y: Math.round(y * u), w: Math.round(ww * u), h: Math.round(hh * u) })
        const board = { ...r(362, 122, 1196, 690), cell, unit: u, aside: r(1136, 214, 408, 450), caption: r(430, 828, 960, 140) }
        const best = cakes.bestCut(cake).cut
        const entry = (p) => ({ position: p, ...cakes.splitAt(cake, p) })
        const rows = [best - 12, best + 9, best + 20].map((p, i) => ({ label: 'P' + i, entry: entry(p), place: i + 1, points: '1' }))
        studio.default.reveal(ctx, board, { task: { cakeSeed: cake.seed }, show: { optimum: entry(best), spread: [] }, rows, standings: rows.map((x, i) => ({ label: x.label, total: '1', place: i + 1 })), counted: true, entries: 3, minEntries: 1 }, 1200, true)
        const t = studio.cakeOn(board, cake)
        // A row of pixels in the middle of the first dash, above the cake.
        const y = Math.round(t.oy - 14 * u) + Math.max(2, Math.round(6 * u))
        const line = ctx.getImageData(0, y, w, 1).data
        const run = (x0, rgb) => {
          const hit = []
          for (let x = x0 - 2 * cell; x < x0 + 2 * cell; x++) if (line[x * 4] === rgb[0] && line[x * 4 + 1] === rgb[1] && line[x * 4 + 2] === rgb[2]) hit.push(x)
          return hit.length ? [hit[0], hit[hit.length - 1] + 1] : null
        }
        const centred = (p, rgb) => {
          const x = geometry.boundaryX(t, p)
          const s = run(x, rgb)
          return s && s[0] + s[1] === 2 * x
        }
        const ok = centred(best, [0xf2, 0xc1, 0x4e]) && rows.every((q) => centred(q.entry.position, [0xf4, 0xec, 0xd8]))
        note(!!ok, w + ' x ' + h + ': the gold line and three cuts are centred on their boundaries', 'best boundary ' + best)
      }
      return JSON.stringify(out)
    })()`),
  ) as Array<{ ok: boolean; name: string; detail: string }>
  for (const r of results) {
    if (!r.ok) failed++
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : ` (${r.detail})`}`)
  }
  const told = await checkFixtures(painted)
  for (const r of told) {
    if (!r.ok) failed++
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : ` (${r.detail})`}`)
  }
  const all = results.length + told.length
  console.log(`${all - failed} of ${all} passed`)
} finally {
  await painted.close()
}
process.exit(failed ? 1 : 0)
