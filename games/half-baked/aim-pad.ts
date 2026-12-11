/**
 * Aiming and confirming a cut on a pixel stage, shared by the phone and the Host's controls.
 *
 * Two steps, so a slip of the thumb is never a cut: drag to aim (the line follows the finger), let
 * go to place the knife, then tap Confirm. Dragging again moves the knife. A tap on Confirm within
 * 250 ms of letting go of the aim is the same thumb, not a decision, and is ignored; Confirm counts
 * only when the finger goes down and up inside it. With a mouse it is the same: press and drag (or
 * click) to place the knife, then click Confirm.
 *
 * Keyboard: arrow keys aim (Shift for 5 columns), Enter places the knife, Enter again confirms.
 */
import type { PixelStage } from '../../client/src/profile/pixel-stage.ts'

export interface AimPadHooks {
  /** The column boundary nearest to a virtual x, clamped to the cake; null without a cake. */
  boundary(vx: number): number | null
  /** The cake's width, for keyboard aiming. */
  cakeWidth(): number | null
  /** Aiming is allowed right now. */
  canAim(): boolean
  /** The Confirm button is shown right now. */
  confirmShown(): boolean
  insideConfirm(vx: number, vy: number): boolean
  /** Touches at or below this row never aim. */
  aimAreaBottom: number
  /** A deliberate Confirm of the placed knife. */
  confirm(position: number): void
  redraw(): void
}

/** A tap on Confirm sooner than this after letting go of the aim is ignored. */
export const CONFIRM_GUARD_MS = 250

export class AimPad {
  /** The aimed boundary (pending until confirmed). */
  aim: number | null = null
  /** The knife is placed and waits for Confirm. */
  aimed = false
  /** While a finger is down: its row, for the touch marker. */
  touchY: number | null = null
  /** Confirm is held down (drawn pressed). */
  pressing = false
  private aimedAt = 0
  private aimPointer: number | null = null
  private pressPointer: number | null = null
  private readonly stage: PixelStage
  private readonly hooks: AimPadHooks

  constructor(stage: PixelStage, hooks: AimPadHooks) {
    this.stage = stage
    this.hooks = hooks
    const c = stage.canvas
    c.addEventListener('pointerdown', (e) => this.down(e))
    c.addEventListener('pointermove', (e) => this.move(e))
    c.addEventListener('pointerup', (e) => this.up(e))
    c.addEventListener('pointercancel', (e) => this.cancel(e))
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener('keydown', (e) => this.key(e))
  }

  /** A new round: nothing aimed. */
  reset(): void {
    this.aim = null
    this.aimed = false
    this.aimPointer = null
    this.pressPointer = null
    this.touchY = null
    this.pressing = false
  }

  private tryConfirm(): void {
    if (this.aim === null || !this.aimed) return
    if (performance.now() - this.aimedAt < CONFIRM_GUARD_MS) return
    this.hooks.confirm(this.aim)
  }

  private setAim(vx: number): void {
    this.aim = this.hooks.boundary(vx)
  }

  private down(e: PointerEvent): void {
    const v = this.stage.toVirtual(e.clientX, e.clientY)
    if (this.hooks.confirmShown() && this.hooks.insideConfirm(v.x, v.y)) {
      this.pressPointer = e.pointerId
      this.pressing = true
      this.stage.canvas.setPointerCapture(e.pointerId)
      this.hooks.redraw()
      return
    }
    if (!this.hooks.canAim() || v.y >= this.hooks.aimAreaBottom) return
    this.aimPointer = e.pointerId
    this.aimed = false
    this.touchY = e.pointerType === 'mouse' ? null : v.y
    this.setAim(v.x)
    this.stage.canvas.setPointerCapture(e.pointerId)
    this.hooks.redraw()
  }

  private move(e: PointerEvent): void {
    const v = this.stage.toVirtual(e.clientX, e.clientY)
    if (e.pointerId === this.aimPointer) {
      if (e.pointerType !== 'mouse') this.touchY = v.y
      this.setAim(v.x)
      this.hooks.redraw()
    } else if (e.pointerId === this.pressPointer) {
      const inside = this.hooks.insideConfirm(v.x, v.y)
      if (inside !== this.pressing) {
        this.pressing = inside
        this.hooks.redraw()
      }
    }
  }

  private placed(): void {
    this.aimPointer = null
    this.touchY = null
    this.aimed = this.aim !== null
    this.aimedAt = performance.now()
  }

  private up(e: PointerEvent): void {
    const v = this.stage.toVirtual(e.clientX, e.clientY)
    if (e.pointerId === this.aimPointer) {
      this.placed()
      this.hooks.redraw()
    } else if (e.pointerId === this.pressPointer) {
      this.pressPointer = null
      this.pressing = false
      if (this.hooks.confirmShown() && this.hooks.insideConfirm(v.x, v.y)) this.tryConfirm()
      this.hooks.redraw()
    }
  }

  private cancel(e: PointerEvent): void {
    if (e.pointerId === this.aimPointer) this.placed()
    if (e.pointerId === this.pressPointer) {
      this.pressPointer = null
      this.pressing = false
    }
    this.hooks.redraw()
  }

  private key(e: KeyboardEvent): void {
    const width = this.hooks.cakeWidth()
    if (width === null || !this.hooks.canAim()) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const step = (e.shiftKey ? 5 : 1) * (e.key === 'ArrowLeft' ? -1 : 1)
      this.aim = Math.max(0, Math.min(width, (this.aim ?? Math.floor(width / 2)) + step))
      this.aimed = false
      this.hooks.redraw()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!this.aimed) {
        if (this.aim === null) this.aim = Math.floor(width / 2)
        this.aimed = true
        this.aimedAt = 0
      } else if (this.hooks.confirmShown()) this.tryConfirm()
      this.hooks.redraw()
    }
  }
}
