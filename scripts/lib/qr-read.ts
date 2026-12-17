/**
 * Reads a QR code back from a picture, for the checks: written from the standard (ISO/IEC 18004) and sharing
 * nothing with the encoder in the client, so that a code is known to say what it should, not only to look like one.
 *
 * It is a strict reader, not a forgiving one. A screenshot has no noise, so the code must be upright, every
 * module uniform, the quiet zone clean for four modules on all sides, and the error correction must find
 * nothing to correct. Versions 1 to 6 (up to 41 modules), which is far more than an address here needs.
 */

export interface Picture {
  width: number
  height: number
  /** RGBA */
  data: Uint8Array
}

export interface ReadQr {
  text: string
  version: number
  level: 'L' | 'M' | 'Q' | 'H'
  /** Pixels per module. */
  module: number
  /** The symbol without its quiet zone, in pixels. */
  x: number
  y: number
  size: number
  /** The colors of light and dark modules: [r, g, b]. */
  light: [number, number, number]
  dark: [number, number, number]
}

type Level = ReadQr['level']

/** Per version and level: error correction codewords per block, then the data codewords of each block. */
const BLOCKS: Array<Record<Level, [number, number[]]>> = [
  { L: [7, [19]], M: [10, [16]], Q: [13, [13]], H: [17, [9]] },
  { L: [10, [34]], M: [16, [28]], Q: [22, [22]], H: [28, [16]] },
  { L: [15, [55]], M: [26, [44]], Q: [18, [17, 17]], H: [22, [13, 13]] },
  { L: [20, [80]], M: [18, [32, 32]], Q: [26, [24, 24]], H: [16, [9, 9, 9, 9]] },
  { L: [26, [108]], M: [24, [43, 43]], Q: [18, [15, 15, 16, 16]], H: [22, [11, 11, 12, 12]] },
  { L: [18, [68, 68]], M: [16, [27, 27, 27, 27]], Q: [24, [19, 19, 19, 19]], H: [28, [15, 15, 15, 15]] },
]

const MASKS: Array<(y: number, x: number) => boolean> = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (_, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
]

/** Every upright QR code in the picture that reads without a single error. */
export function readQrCodes(p: Picture): ReadQr[] {
  const dark = new Uint8Array(p.width * p.height)
  for (let i = 0; i < dark.length; i++) {
    const o = i * 4
    dark[i] = 0.299 * (p.data[o] as number) + 0.587 * (p.data[o + 1] as number) + 0.114 * (p.data[o + 2] as number) < 128 ? 1 : 0
  }
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= p.width || y >= p.height ? -1 : (dark[y * p.width + x] as number))

  // Finder patterns by their top left corner: seven modules of 1 1 3 1 1 along the middle, both ways.
  const finders = new Map<string, { x: number; y: number; m: number }>()
  const pattern = (x: number, y: number, m: number): boolean => {
    for (let my = 0; my < 7; my++) {
      for (let mx = 0; mx < 7; mx++) {
        const ring = Math.max(Math.abs(mx - 3), Math.abs(my - 3))
        const cx = x + mx * m + (m >> 1)
        const cy = y + my * m + (m >> 1)
        if (at(cx, cy) !== (ring === 2 ? 0 : 1)) return false
      }
    }
    return true
  }
  for (let y = 0; y < p.height; y++) {
    let run = 0
    for (let x = 0; x < p.width; x++) {
      if (at(x, y) === 1) {
        run++
        continue
      }
      // A dark run of exactly seven modules that ends here: the top edge of a finder pattern.
      if (run >= 14 && run % 7 === 0) {
        const m = run / 7
        const left = x - run
        if (at(left + m, y - 1) !== 1 && pattern(left, y, m)) finders.set(`${left},${y}`, { x: left, y, m })
      }
      run = 0
    }
  }
  const list = [...finders.values()]
  const found: ReadQr[] = []
  for (const a of list) {
    for (const right of list) {
      if (right.y !== a.y || right.m !== a.m || right.x <= a.x) continue
      const n = (right.x - a.x) / a.m + 7
      if (!list.some((f) => f.x === a.x && f.y === a.y + right.x - a.x && f.m === a.m)) continue
      const version = (n - 17) / 4
      if (!Number.isInteger(version) || version < 1 || version > BLOCKS.length) continue
      const code = readSymbol(p, dark, a.x, a.y, a.m, n, version)
      if (code) found.push(code)
    }
  }
  return found
}

function readSymbol(p: Picture, dark: Uint8Array, x0: number, y0: number, m: number, n: number, version: number): ReadQr | null {
  const color = (x: number, y: number): [number, number, number] => {
    const o = (y * p.width + x) * 4
    return [p.data[o] as number, p.data[o + 1] as number, p.data[o + 2] as number]
  }
  const same = (a: readonly number[], b: readonly number[]): boolean => a.every((v, i) => v === b[i])
  const darkInk = color(x0, y0)
  const lightInk = color(x0 + m, y0 + m)
  // Four clean modules all round, and every module one flat color.
  const q = 4 * m
  if (x0 < q || y0 < q || x0 + n * m + q > p.width || y0 + n * m + q > p.height) return null
  for (let y = y0 - q; y < y0 + n * m + q; y++) {
    for (let x = x0 - q; x < x0 + n * m + q; x++) {
      const inside = x >= x0 && y >= y0 && x < x0 + n * m && y < y0 + n * m
      const want = inside
        ? dark[(y0 + Math.floor((y - y0) / m) * m + (m >> 1)) * p.width + x0 + Math.floor((x - x0) / m) * m + (m >> 1)]
          ? darkInk
          : lightInk
        : lightInk
      if (!same(color(x, y), want)) return null
    }
  }
  const bit = (y: number, x: number): number => dark[(y0 + y * m + (m >> 1)) * p.width + x0 + x * m + (m >> 1)] as number

  // Format information, both copies: five data bits, ten check bits, xor 101010000010010.
  const first = [...[0, 1, 2, 3, 4, 5, 7, 8].map((i) => bit(8, i)), ...[7, 5, 4, 3, 2, 1, 0].map((i) => bit(i, 8))]
  const second = [...[1, 2, 3, 4, 5, 6, 7].map((i) => bit(n - i, 8)), ...[8, 7, 6, 5, 4, 3, 2, 1].map((i) => bit(8, n - i))]
  if (!same(first, second)) return null
  const format = first.reduce((v, b) => (v << 1) | b, 0) ^ 0b101010000010010
  let check = format
  for (let i = 14; i >= 10; i--) if (check & (1 << i)) check ^= 0b10100110111 << (i - 10)
  if (check !== 0) return null
  const level = (['M', 'L', 'H', 'Q'] as const)[(format >> 13) & 3] as Level
  const mask = MASKS[(format >> 10) & 7] as (y: number, x: number) => boolean

  const align = version === 1 ? -1 : 4 * version + 10
  const isFunction = (y: number, x: number): boolean =>
    (x <= 8 && y <= 8) ||
    (x >= n - 8 && y <= 8) ||
    (x <= 8 && y >= n - 8) ||
    x === 6 ||
    y === 6 ||
    (align > 0 && Math.abs(x - align) <= 2 && Math.abs(y - align) <= 2)

  // The bits in their order: two columns at a time from the right, up and down in turn, the timing column left out.
  const bits: number[] = []
  let up = true
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right = 5
    for (let i = 0; i < n; i++) {
      const y = up ? n - 1 - i : i
      for (const x of [right, right - 1]) if (!isFunction(y, x)) bits.push(bit(y, x) ^ (mask(y, x) ? 1 : 0))
    }
    up = !up
  }
  const words: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((v, b) => (v << 1) | b, 0))

  const [ec, sizes] = (BLOCKS[version - 1] as Record<Level, [number, number[]]>)[level]
  const blocks = sizes.map(() => [] as number[])
  let k = 0
  for (let i = 0; i < Math.max(...sizes); i++) sizes.forEach((s, b) => (i < s ? blocks[b]?.push(words[k++] as number) : undefined))
  const data = blocks.flatMap((b) => [...b])
  for (let i = 0; i < ec; i++) for (const b of blocks) b.push(words[k++] as number)
  for (const b of blocks) if (!isCodeword(b, ec)) return null

  const text = decode(data)
  return text === null ? null : { text, version, level, module: m, x: x0, y: y0, size: n * m, light: lightInk, dark: darkInk }
}

/** Whether every syndrome of a Reed-Solomon block over GF(256) is zero: nothing in it is wrong. */
function isCodeword(block: readonly number[], ec: number): boolean {
  const times2 = (v: number): number => ((v << 1) ^ (v & 0x80 ? 0x11d : 0)) & 0xff
  const multiply = (a: number, b: number): number => {
    let out = 0
    for (let i = 7; i >= 0; i--) out = times2(out) ^ ((b >> i) & 1 ? a : 0)
    return out
  }
  let root = 1
  for (let i = 0; i < ec; i++) {
    let s = 0
    for (const w of block) s = multiply(s, root) ^ w
    if (s !== 0) return false
    root = times2(root)
  }
  return true
}

const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'

function decode(data: readonly number[]): string | null {
  const bits = data.flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1))
  let at = 0
  const take = (n: number): number => {
    let v = 0
    for (let i = 0; i < n; i++) v = (v << 1) | (bits[at++] ?? 0)
    return v
  }
  let out = ''
  while (bits.length - at >= 4) {
    const mode = take(4)
    if (mode === 0) return out
    if (mode === 4) {
      const n = take(8)
      out += Buffer.from(Array.from({ length: n }, () => take(8))).toString('utf8')
    } else if (mode === 2) {
      const n = take(9)
      for (let i = 0; i + 1 < n; i += 2) {
        const v = take(11)
        out += `${ALPHANUMERIC[Math.floor(v / 45)]}${ALPHANUMERIC[v % 45]}`
      }
      if (n % 2) out += ALPHANUMERIC[take(6)]
    } else if (mode === 1) {
      let n = take(10)
      for (; n >= 3; n -= 3) out += String(take(10)).padStart(3, '0')
      if (n) out += String(take(n === 2 ? 7 : 4)).padStart(n, '0')
    } else return null
  }
  return out
}
