/**
 * Pixel stage: a canvas with a fixed virtual resolution, scaled up by whole numbers only.
 *
 * You draw into `stage.ctx`, which is exactly `width` x `height` virtual pixels, then call
 * `present()`. The frame is copied to the visible canvas with nearest-neighbor scaling.
 *
 * Scale rules (see docs/graphic-profile.md, "Scaling"):
 * - The scale is counted in device pixels, so every virtual pixel is an exact k x k square of
 *   physical pixels even at a device pixel ratio of 1.5 or 2.625.
 * - A stage is never shown below 1 CSS pixel per virtual pixel; that would be downscaling.
 *   If even that does not fit, the stage keeps the minimum and reports `fits: false`.
 * - 'fit' mode picks the largest whole-number scale that fits the container.
 * - 'fixed' mode shows an exact CSS size (1x thumbnail, 4x capture view). When the device pixel
 *   ratio makes that a fractional number of device pixels, `exact` is false and the browser's
 *   nearest-neighbor scaling makes some pixel rows one device pixel wider. Colors stay exact.
 */

export type StageMode = { kind: 'fit'; maxCssScale?: number } | { kind: 'fixed'; cssScale: number }

export interface ScaleInput {
  /** Virtual resolution. */
  width: number
  height: number
  /** Space available in CSS px. Use Infinity for "no limit". */
  availableWidth: number
  availableHeight: number
  devicePixelRatio: number
  mode?: StageMode
}

export interface ScaleChoice {
  /** Device pixels per virtual pixel. A whole number whenever `exact` is true. */
  deviceScale: number
  /** CSS pixels per virtual pixel. */
  cssScale: number
  /** Size of the canvas element in CSS px. */
  cssWidth: number
  cssHeight: number
  /** Size of the canvas backing store in device px. */
  backingWidth: number
  backingHeight: number
  /** Every virtual pixel covers the same whole number of device pixels. */
  exact: boolean
  /** The stage fits the available space. */
  fits: boolean
}

const EPS = 1e-6

export function chooseScale(input: ScaleInput): ScaleChoice {
  const { width, height } = input
  if (!(width > 0 && height > 0 && Number.isInteger(width) && Number.isInteger(height))) {
    throw new RangeError(`Virtual size must be positive whole numbers, got ${width}x${height}`)
  }
  const dpr = Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0 ? input.devicePixelRatio : 1
  const mode: StageMode = input.mode ?? { kind: 'fit' }
  const availW = Math.max(0, input.availableWidth)
  const availH = Math.max(0, input.availableHeight)

  if (mode.kind === 'fixed') {
    if (!(Number.isInteger(mode.cssScale) && mode.cssScale >= 1)) {
      throw new RangeError(`Fixed CSS scale must be a whole number >= 1, got ${mode.cssScale}`)
    }
    const raw = mode.cssScale * dpr
    const exact = Math.abs(raw - Math.round(raw)) < EPS
    const deviceScale = exact ? Math.round(raw) : raw
    const cssWidth = width * mode.cssScale
    const cssHeight = height * mode.cssScale
    return {
      deviceScale,
      cssScale: mode.cssScale,
      cssWidth,
      cssHeight,
      backingWidth: Math.round(width * deviceScale),
      backingHeight: Math.round(height * deviceScale),
      exact,
      fits: cssWidth <= availW + EPS && cssHeight <= availH + EPS,
    }
  }

  // Never below one CSS pixel per virtual pixel.
  const minDevice = Math.max(1, Math.ceil(dpr - EPS))
  const fitDevice = Math.floor(Math.min((availW * dpr) / width, (availH * dpr) / height) + EPS)
  const capDevice = mode.maxCssScale !== undefined ? Math.max(minDevice, Math.floor(mode.maxCssScale * dpr + EPS)) : Number.POSITIVE_INFINITY
  const fits = fitDevice >= minDevice
  const deviceScale = fits ? Math.min(fitDevice, capDevice) : minDevice
  return {
    deviceScale,
    cssScale: deviceScale / dpr,
    cssWidth: (width * deviceScale) / dpr,
    cssHeight: (height * deviceScale) / dpr,
    backingWidth: width * deviceScale,
    backingHeight: height * deviceScale,
    exact: true,
    fits,
  }
}

export interface PixelStageOptions {
  width: number
  height: number
  /** A mode, or a function read on every fit (for a mode that depends on the viewport). */
  mode?: StageMode | (() => StageMode)
  /** Extra height limit in CSS px, read on every fit (for example a share of the viewport). */
  maxHeight?: () => number
  /** Called after every re-fit, before the next present(). */
  onFit?: (choice: ScaleChoice) => void
  /** Class names for the visible canvas. */
  className?: string
}

/** Draws on top of the scaled frame at device resolution (for hairlines that mark a boundary). */
export type Overlay = (ctx: CanvasRenderingContext2D, choice: ScaleChoice) => void

export class PixelStage {
  readonly width: number
  readonly height: number
  /** The visible canvas. Put it in the DOM via the container passed to the constructor. */
  readonly canvas: HTMLCanvasElement
  /** The virtual frame. Draw here with whole-number coordinates. */
  readonly ctx: CanvasRenderingContext2D
  choice: ScaleChoice
  overlay: Overlay | null = null

  private readonly frame: HTMLCanvasElement
  private readonly view: CanvasRenderingContext2D
  private readonly container: HTMLElement
  private readonly options: PixelStageOptions
  private readonly resizeObserver: ResizeObserver
  private dprQuery: MediaQueryList | null = null
  private readonly onWindowResize = (): void => this.fit()
  private readonly onDprChange = (): void => {
    this.watchDpr()
    this.fit()
  }

  constructor(container: HTMLElement, options: PixelStageOptions) {
    this.container = container
    this.options = options
    this.width = options.width
    this.height = options.height

    this.frame = document.createElement('canvas')
    this.frame.width = this.width
    this.frame.height = this.height
    this.ctx = get2d(this.frame)

    this.canvas = document.createElement('canvas')
    this.canvas.className = ['pixel-stage', options.className ?? ''].join(' ').trim()
    this.view = get2d(this.canvas)
    container.append(this.canvas)

    this.choice = this.measure()
    this.apply(this.choice)

    this.resizeObserver = new ResizeObserver(() => this.fit())
    this.resizeObserver.observe(container)
    window.addEventListener('resize', this.onWindowResize)
    this.watchDpr()
  }

  /** Recomputes the scale; resizes and re-presents only when something changed. */
  fit(): void {
    const next = this.measure()
    const prev = this.choice
    if (
      next.backingWidth !== prev.backingWidth ||
      next.backingHeight !== prev.backingHeight ||
      next.cssWidth !== prev.cssWidth ||
      next.cssHeight !== prev.cssHeight
    ) {
      this.choice = next
      this.apply(next)
      this.options.onFit?.(next)
      this.present()
    }
  }

  /** Copies the virtual frame to the visible canvas with nearest-neighbor scaling. */
  present(): void {
    const c = this.choice
    this.view.imageSmoothingEnabled = false
    this.view.clearRect(0, 0, c.backingWidth, c.backingHeight)
    this.view.drawImage(this.frame, 0, 0, this.width, this.height, 0, 0, c.backingWidth, c.backingHeight)
    if (this.overlay) {
      this.view.save()
      this.overlay(this.view, c)
      this.view.restore()
    }
  }

  /** Converts a client (CSS px) position to virtual pixel coordinates (not rounded). */
  toVirtual(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * this.width,
      y: ((clientY - rect.top) / rect.height) * this.height,
    }
  }

  destroy(): void {
    this.resizeObserver.disconnect()
    window.removeEventListener('resize', this.onWindowResize)
    this.dprQuery?.removeEventListener('change', this.onDprChange)
    this.canvas.remove()
  }

  private measure(): ScaleChoice {
    const style = getComputedStyle(this.container)
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
    const availableWidth = this.container.clientWidth - padX
    const availableHeight = this.options.maxHeight ? this.options.maxHeight() : Number.POSITIVE_INFINITY
    return chooseScale({
      width: this.width,
      height: this.height,
      availableWidth,
      availableHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      mode: typeof this.options.mode === 'function' ? this.options.mode() : this.options.mode,
    })
  }

  private apply(c: ScaleChoice): void {
    this.canvas.width = c.backingWidth
    this.canvas.height = c.backingHeight
    this.canvas.style.width = `${c.cssWidth}px`
    this.canvas.style.height = `${c.cssHeight}px`
    this.canvas.dataset.scale = String(c.deviceScale)
    this.canvas.dataset.exact = String(c.exact)
  }

  /** Browser zoom and moving to another monitor change the device pixel ratio. */
  private watchDpr(): void {
    this.dprQuery?.removeEventListener('change', this.onDprChange)
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    this.dprQuery.addEventListener('change', this.onDprChange)
  }
}

function get2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { alpha: true })
  if (!ctx) throw new Error('Canvas 2D is not available')
  ctx.imageSmoothingEnabled = false
  return ctx
}

/** Height of the small viewport (100svh) in CSS px. Stable while mobile browser bars slide. */
export function smallViewportHeight(): number {
  const probe = document.createElement('div')
  probe.style.position = 'fixed'
  probe.style.top = '0'
  probe.style.height = '100svh'
  probe.style.width = '0'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  document.body.append(probe)
  const h = probe.getBoundingClientRect().height || window.innerHeight
  probe.remove()
  return h
}
