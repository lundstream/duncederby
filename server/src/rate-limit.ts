/** A token bucket: `capacity` messages saved up, refilled at `perSecond`. */
export class TokenBucket {
  private tokens: number
  private last: number
  private readonly capacity: number
  private readonly perMs: number
  private readonly now: () => number

  constructor(capacity: number, perSecond: number, now: () => number = Date.now) {
    this.capacity = capacity
    this.perMs = perSecond / 1000
    this.now = now
    this.tokens = capacity
    this.last = now()
  }

  take(): boolean {
    const t = this.now()
    this.tokens = Math.min(this.capacity, this.tokens + (t - this.last) * this.perMs)
    this.last = t
    if (this.tokens < 1) return false
    this.tokens -= 1
    return true
  }
}
