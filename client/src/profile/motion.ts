/**
 * Motion rules (docs/graphic-profile.md, section 7) as code.
 *
 * Positions may tween smoothly but are rounded to whole virtual pixels when drawn. Nothing is
 * rotated or scaled by a non-integer factor, and nothing fades: alpha blending would create
 * colors outside the palette. Under prefers-reduced-motion the end state is shown directly.
 */

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export type Easing = (t: number) => number

export const easing = {
  linear: ((t) => t) as Easing,
  out: ((t) => 1 - (1 - t) * (1 - t)) as Easing,
  in: ((t) => t * t) as Easing,
  inOut: ((t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)) as Easing,
}

/** Progress 0..1 of a segment that starts at `start` and lasts `duration` ms, at time `now`. */
export function progress(now: number, start: number, duration: number): number {
  if (duration <= 0) return now >= start ? 1 : 0
  return Math.min(1, Math.max(0, (now - start) / duration))
}

/** A position between a and b, rounded to a whole virtual pixel. */
export function tweenPx(a: number, b: number, t: number, ease: Easing = easing.inOut): number {
  return Math.round(a + (b - a) * ease(Math.min(1, Math.max(0, t))))
}

/** Which of `count` discrete steps is showing after `elapsed` ms when each step lasts `each` ms. */
export function discreteStep(elapsed: number, each: number, count: number): number {
  if (elapsed <= 0) return 0
  return Math.min(count, Math.floor(elapsed / each) + 1)
}

/** Shared timings in ms. */
export const TIMING = {
  knife: 240,
  separate: 260,
  travel: 560,
  tiltStep: 150,
  /** The tipped scale alone, before any number appears: the scale tells the joke first. */
  beat: 500,
  hold: 1100,
  capDrop: 520,
  stampDelay: 300,
} as const
