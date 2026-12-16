/**
 * The shot: how the painted studio is composed on the TV. Everything is placed in a 1920 x 1080
 * design space and drawn at device resolution (`unit` device pixels per design unit).
 *
 * Back to front: the studio (a 16:9 crop of the wider master, centred on the board, never
 * stretched), what is written on the board, the Presenter and the Judge with his gavel, the feed
 * in the camera's viewfinder, and the foreground (camera and audience). The two characters and the
 * foreground are placed on their own, not with the crop. Light is gradients and opacity over the
 * painting; it changes at phase boundaries only and nothing here moves by itself.
 */
import type { StudioArt } from './art.ts'

export const DESIGN_W = 1920
export const DESIGN_H = 1080

/** The chalkboard's inner edge (design units), measured on the cropped studio. */
export const BOARD = { x: 362, y: 122, w: 1196, h: 690 } as const

/** The characters' squares. Both expressions of a character share one square, so they never jump. */
const PRESENTER = { x: -70, y: 326, size: 560 } as const
const JUDGE = { x: 1372, y: 430, size: 640 } as const

/** The foreground spans the width; its dark lower edge leaves the frame. */
const FOREGROUND = { x: 0, y: 518, w: 1920 } as const
/** Corners of the camera's screen, in the foreground master's pixels. */
const APERTURE = [
  [116, 197],
  [245, 222],
  [235, 328],
  [105, 306],
] as const
/** The red lamp on top of the camera, in the same pixels. */
const LAMP = { x: 190, y: 112, rx: 62, ry: 46 } as const
/**
 * Loose strokes the painting has around two raised hands in the audience (x, y, w, h in the same pixels). In
 * this shot they land on the Judge's collar and sleeve, so they are left out; no figure reaches into them.
 */
const LOOSE_STROKES = [
  [1969, 224, 39, 42],
  [2007, 209, 20, 47],
  [1965, 264, 33, 19],
  [1743, 397, 19, 37],
  [1712, 404, 24, 33],
  [1755, 421, 16, 17],
] as const
/** The feed: the Presenter's square scaled so his face fills the screen, overscanned under the frame. */
const FEED = { size: 400, faceX: 0.372, faceY: 0.254 } as const

/** The gavel on the Judge's master, and the grip it turns around on its own master. */
const GAVEL_AT = { x: 90, y: 430 } as const
const GAVEL_GRIP = { x: 244, y: 287 } as const

export type Light = 'lobby' | 'play' | 'closed' | 'focus' | 'reveal' | 'board' | 'end'

export interface ShotState {
  presenter: 'smug' | 'nervous'
  judge: 'unimpressed' | 'raised'
  /** The gavel's turn around its grip, in radians. */
  gavel: number
  light: Light
}

/** How dark the room around the board and the figures in front of it are, and the warm light, per phase (0 to 1). */
const LIGHTS: Record<Light, { room: number; figures: number; warm: number }> = {
  lobby: { room: 0, figures: 0, warm: 0.16 },
  play: { room: 0.34, figures: 0.28, warm: 0.04 },
  closed: { room: 0.46, figures: 0.42, warm: 0 },
  focus: { room: 0.6, figures: 0.4, warm: 0 },
  reveal: { room: 0.3, figures: 0.06, warm: 0.04 },
  board: { room: 0.46, figures: 0.28, warm: 0 },
  end: { room: 0.06, figures: 0, warm: 0.14 },
}

type Ctx = CanvasRenderingContext2D

/** The camera screen's corners on the canvas (device pixels); `fk` is device pixels per master pixel. */
function aperture(u: number, fk: number): Array<[number, number]> {
  return APERTURE.map((p) => [FOREGROUND.x * u + p[0] * fk, FOREGROUND.y * u + p[1] * fk])
}

function trace(c: Ctx, points: Array<[number, number]>): void {
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
}

/** One cached layer: redrawn only when its key changes. */
class Layer {
  private key = ''
  private readonly canvas = document.createElement('canvas')

  get(key: string, w: number, h: number, paint: (ctx: Ctx) => void): HTMLCanvasElement {
    if (key !== this.key) {
      this.canvas.width = w
      this.canvas.height = h
      const ctx = this.canvas.getContext('2d')
      if (ctx) {
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        paint(ctx)
      }
      this.key = key
    }
    return this.canvas
  }
}

export class Shot {
  readonly art: StudioArt
  private readonly back = new Layer()
  private readonly front = new Layer()
  /** The camera and the audience, without the loose strokes. */
  private readonly foreground: HTMLCanvasElement

  constructor(art: StudioArt) {
    this.art = art
    const { image, scale } = art.foreground
    this.foreground = document.createElement('canvas')
    this.foreground.width = image.naturalWidth
    this.foreground.height = image.naturalHeight
    const c = this.foreground.getContext('2d')
    if (!c) throw new Error('Canvas 2D is not available')
    c.drawImage(image, 0, 0)
    for (const [x, y, w, h] of LOOSE_STROKES) {
      const [x0, y0, x1, y1] = [x, y, x + w, y + h].map((v) => Math.round(v * scale)) as [number, number, number, number]
      c.clearRect(x0, y0, x1 - x0, y1 - y0)
    }
  }

  /** The studio behind the board's writing. */
  drawBack(ctx: Ctx, w: number, h: number, s: ShotState): void {
    const layer = this.back.get(`${w}x${h}|${s.light}`, w, h, (c) => {
      const u = w / DESIGN_W
      const light = LIGHTS[s.light]
      const img = this.art.studio.image
      // One scale for both directions: the crop covers the frame, the rest over it is a fraction of a pixel.
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      c.drawImage(img, (w - img.naturalWidth * k) / 2, 0, img.naturalWidth * k, img.naturalHeight * k)
      if (light.warm > 0) {
        const g = c.createRadialGradient(w / 2, h * 0.36, 0, w / 2, h * 0.36, w * 0.62)
        g.addColorStop(0, `rgba(255,186,96,${light.warm})`)
        g.addColorStop(1, 'rgba(255,150,60,0)')
        c.globalCompositeOperation = 'lighter'
        c.fillStyle = g
        c.fillRect(0, 0, w, h)
        c.globalCompositeOperation = 'source-over'
      }
      if (light.room > 0) {
        // The room steps back around the board; the board itself keeps its light.
        c.save()
        c.translate((BOARD.x + BOARD.w / 2) * u, (BOARD.y + BOARD.h / 2) * u)
        c.scale(1, 0.62)
        const g = c.createRadialGradient(0, 0, BOARD.w * 0.5 * u, 0, 0, BOARD.w * 0.92 * u)
        g.addColorStop(0, 'rgba(3,10,9,0)')
        g.addColorStop(1, `rgba(3,10,9,${light.room + 0.2})`)
        c.fillStyle = g
        c.fillRect(-w, -h * 2, w * 2, h * 4)
        c.restore()
      }
    })
    ctx.drawImage(layer, 0, 0)
  }

  /** The figures, the viewfinder and the foreground, in front of the board's writing. */
  drawFront(ctx: Ctx, w: number, h: number, s: ShotState): void {
    const gavel = Math.round(s.gavel * 500) / 500
    const layer = this.front.get(`${w}x${h}|${s.presenter}|${s.judge}|${gavel}|${s.light}`, w, h, (c) => {
      const u = w / DESIGN_W
      const presenter = this.art[`presenter-${s.presenter}`].image
      c.drawImage(presenter, PRESENTER.x * u, PRESENTER.y * u, PRESENTER.size * u, PRESENTER.size * u)
      const judge = this.art[`judge-${s.judge}`]
      const jk = (JUDGE.size / judge.master.width) * u
      c.drawImage(judge.image, JUDGE.x * u, JUDGE.y * u, JUDGE.size * u, JUDGE.size * u)
      const g = this.art.gavel
      c.save()
      c.translate(JUDGE.x * u + (GAVEL_AT.x + GAVEL_GRIP.x) * jk, JUDGE.y * u + (GAVEL_AT.y + GAVEL_GRIP.y) * jk)
      c.rotate(gavel)
      c.drawImage(g.image, -GAVEL_GRIP.x * jk, -GAVEL_GRIP.y * jk, g.master.width * jk, g.master.height * jk)
      c.restore()
      this.drawCamera(c, u, presenter)

      const dim = LIGHTS[s.light].figures
      if (dim <= 0) return
      // Only what is painted in this layer gets darker.
      c.globalCompositeOperation = 'source-atop'
      c.fillStyle = `rgba(4,14,12,${dim})`
      c.fillRect(0, 0, w, h)
      c.globalCompositeOperation = 'source-over'
      // The camera is on air: its lamp and its screen keep their light.
      const fk = (FOREGROUND.w / this.art.foreground.master.width) * u
      c.save()
      c.beginPath()
      c.ellipse(FOREGROUND.x * u + LAMP.x * fk, FOREGROUND.y * u + LAMP.y * fk, LAMP.rx * fk, LAMP.ry * fk, 0, 0, Math.PI * 2)
      trace(c, aperture(u, fk))
      c.clip()
      this.drawCamera(c, u, presenter)
      c.restore()
    })
    ctx.drawImage(layer, 0, 0)
  }

  /** The viewfinder's feed (the same picture of the Presenter as the large figure) and, over it, the camera and the audience. */
  private drawCamera(c: Ctx, u: number, presenter: CanvasImageSource): void {
    const fg = this.art.foreground
    const fk = (FOREGROUND.w / fg.master.width) * u
    const corners = aperture(u, fk)
    const x = corners.reduce((n, p) => n + p[0] / 4, 0)
    const y = corners.reduce((n, p) => n + p[1] / 4, 0)
    c.save()
    c.beginPath()
    trace(c, corners)
    // A little wider than the opening, so no gap shows at its soft edge; the frame covers the rest.
    c.lineWidth = 8 * u
    c.lineJoin = 'round'
    c.strokeStyle = '#3a1d0e'
    c.stroke()
    c.clip()
    c.fillStyle = '#5a2c12'
    c.fillRect(x - 200 * u, y - 200 * u, 400 * u, 400 * u)
    c.drawImage(presenter, x - FEED.size * FEED.faceX * u, y - FEED.size * FEED.faceY * u, FEED.size * u, FEED.size * u)
    c.restore()
    c.drawImage(this.foreground, FOREGROUND.x * u, FOREGROUND.y * u, fg.master.width * fk, fg.master.height * fk)
  }
}
