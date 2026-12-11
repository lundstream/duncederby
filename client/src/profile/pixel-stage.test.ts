import { describe, expect, it } from 'vitest'
import { chooseScale } from './pixel-stage.ts'

const phone = { width: 180, height: 320 }
const host = { width: 320, height: 180 }

describe('chooseScale (fit)', () => {
  it('picks the largest whole scale that fits at dpr 1', () => {
    const c = chooseScale({ ...phone, availableWidth: 400, availableHeight: 1000, devicePixelRatio: 1 })
    expect(c.deviceScale).toBe(2)
    expect(c.cssWidth).toBe(360)
    expect(c.cssHeight).toBe(640)
    expect(c.backingWidth).toBe(360)
    expect(c.exact).toBe(true)
    expect(c.fits).toBe(true)
  })

  it('is limited by height when height is the tighter side', () => {
    const c = chooseScale({ ...phone, availableWidth: 2000, availableHeight: 700, devicePixelRatio: 1 })
    expect(c.deviceScale).toBe(2)
  })

  it('counts in device pixels at a fractional device pixel ratio', () => {
    // A 412 CSS px wide Android phone at dpr 2.625 has 1081 device px: 6 device px per virtual px.
    const c = chooseScale({ ...phone, availableWidth: 412, availableHeight: Infinity, devicePixelRatio: 2.625 })
    expect(c.deviceScale).toBe(6)
    expect(c.backingWidth).toBe(1080)
    expect(c.cssWidth).toBeCloseTo(411.43, 2)
    expect(Number.isInteger(c.deviceScale)).toBe(true)
  })

  it('uses whole device scales at dpr 3', () => {
    const c = chooseScale({ ...phone, availableWidth: 358, availableHeight: Infinity, devicePixelRatio: 3 })
    expect(c.deviceScale).toBe(5)
    expect(c.cssWidth).toBe(300)
  })

  it('never goes below one CSS pixel per virtual pixel', () => {
    // 288 CSS px cannot hold a 320 px wide stage at 1x. Downscaling is forbidden, so it overflows.
    const c = chooseScale({ ...host, availableWidth: 288, availableHeight: Infinity, devicePixelRatio: 1 })
    expect(c.deviceScale).toBe(1)
    expect(c.cssWidth).toBe(320)
    expect(c.fits).toBe(false)
  })

  it('rounds the minimum up at a fractional dpr so 1 CSS px per pixel is still met', () => {
    const c = chooseScale({ ...host, availableWidth: 330, availableHeight: Infinity, devicePixelRatio: 1.5 })
    // 330 * 1.5 = 495 device px; 495 / 320 = 1.55 -> 1 device px would be below 1 CSS px, so 2.
    expect(c.deviceScale).toBe(2)
    expect(c.cssWidth).toBeCloseTo(426.67, 2)
    expect(c.fits).toBe(false)
  })

  it('fits a 320 x 180 scene exactly in a 320 CSS px wide viewport at 1x', () => {
    const c = chooseScale({ ...host, availableWidth: 320, availableHeight: Infinity, devicePixelRatio: 2 })
    expect(c.deviceScale).toBe(2)
    expect(c.cssWidth).toBe(320)
    expect(c.fits).toBe(true)
  })

  it('respects a maximum CSS scale', () => {
    const c = chooseScale({
      ...host,
      availableWidth: 5000,
      availableHeight: 5000,
      devicePixelRatio: 2,
      mode: { kind: 'fit', maxCssScale: 3 },
    })
    expect(c.deviceScale).toBe(6)
    expect(c.cssScale).toBe(3)
  })

  it('treats a missing or broken dpr as 1', () => {
    const c = chooseScale({ ...phone, availableWidth: 400, availableHeight: Infinity, devicePixelRatio: Number.NaN })
    expect(c.deviceScale).toBe(2)
  })

  it('tolerates float noise in the available size', () => {
    const c = chooseScale({ ...host, availableWidth: 639.9999999, availableHeight: Infinity, devicePixelRatio: 1 })
    expect(c.deviceScale).toBe(2)
  })

  it('rejects non-integer virtual sizes', () => {
    expect(() => chooseScale({ width: 10.5, height: 10, availableWidth: 100, availableHeight: 100, devicePixelRatio: 1 })).toThrow()
  })
})

describe('chooseScale (fixed)', () => {
  it('renders the 1280 x 720 capture view at exactly 4x', () => {
    const c = chooseScale({ ...host, availableWidth: 1400, availableHeight: Infinity, devicePixelRatio: 1, mode: { kind: 'fixed', cssScale: 4 } })
    expect(c.cssWidth).toBe(1280)
    expect(c.cssHeight).toBe(720)
    expect(c.backingWidth).toBe(1280)
    expect(c.exact).toBe(true)
  })

  it('stays exact at dpr 1.25 (4 x 1.25 = 5 device px)', () => {
    const c = chooseScale({ ...host, availableWidth: 1400, availableHeight: Infinity, devicePixelRatio: 1.25, mode: { kind: 'fixed', cssScale: 4 } })
    expect(c.deviceScale).toBe(5)
    expect(c.exact).toBe(true)
  })

  it('reports a 1x thumbnail at dpr 1.5 as not exact', () => {
    const c = chooseScale({ ...host, availableWidth: 400, availableHeight: Infinity, devicePixelRatio: 1.5, mode: { kind: 'fixed', cssScale: 1 } })
    expect(c.cssWidth).toBe(320)
    expect(c.exact).toBe(false)
    expect(c.backingWidth).toBe(480)
  })

  it('reports when a fixed stage does not fit', () => {
    const c = chooseScale({ ...host, availableWidth: 360, availableHeight: Infinity, devicePixelRatio: 3, mode: { kind: 'fixed', cssScale: 4 } })
    expect(c.fits).toBe(false)
  })

  it('rejects fractional fixed scales', () => {
    expect(() => chooseScale({ ...host, availableWidth: 400, availableHeight: 400, devicePixelRatio: 1, mode: { kind: 'fixed', cssScale: 0.5 } })).toThrow()
  })
})
