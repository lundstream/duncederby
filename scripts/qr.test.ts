/**
 * The QR codes of the TV, made by the client's encoder and read back by a reader that shares nothing with it
 * (lib/qr-read.ts). That the codes on the real screens read the same is checked in a browser
 * (verify-party-start.ts).
 */
import { describe, expect, it } from 'vitest'
import { type QrMatrix, QUIET, qrBox } from '../client/src/common/qr.ts'
import { qrMatrix } from '../client/src/common/qr-encode.ts'
import { joinAddress, setupAddress } from '../client/src/stage/party-start.ts'
import { type Picture, readQrCodes } from './lib/qr-read.ts'

/** A flat picture of a code on a ground of its light color, `spoil` modules turned over. */
function picture(qr: QrMatrix, module: number, spoil: Array<[number, number]> = []): Picture {
  const side = (qr.length + QUIET * 2) * module + 20
  const data = new Uint8Array(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const my = Math.floor((y - 10) / module) - QUIET
      const mx = Math.floor((x - 10) / module) - QUIET
      const turned = spoil.some(([sx, sy]) => sx === mx && sy === my)
      if ((qr[my]?.[mx] ?? false) !== turned) data.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3)
    }
  }
  return { width: side, height: side, data }
}

describe('QR codes', () => {
  it('say exactly the address they should', () => {
    for (const base of ['https://play.example.com', 'https://dev.example.com', 'https://a-much-longer-name.party.example.com', 'http://192.0.2.7:8090']) {
      for (const text of [joinAddress(base, 'NNLR'), setupAddress(base, '742619'), setupAddress(base, '000007')]) {
        for (const module of [2, 3, 8, 12]) {
          const codes = readQrCodes(picture(qrMatrix(text), module))
          expect(codes.map((c) => c.text)).toEqual([text])
          expect(codes[0]).toMatchObject({ level: 'M', module, light: [255, 255, 255], dark: [0, 0, 0] })
        }
      }
    }
  })

  it('are refused by the reader when a module is wrong or the quiet zone is not clean', () => {
    const qr = qrMatrix('https://play.example.com/NNLR')
    expect(readQrCodes(picture(qr, 4))).toHaveLength(1)
    expect(readQrCodes(picture(qr, 4, [[12, 12]]))).toHaveLength(0)
    expect(readQrCodes(picture(qr, 4, [[-3, 5]]))).toHaveLength(0)
  })

  it('get whole pixels per module and a quiet zone of four modules', () => {
    const qr = qrMatrix('https://play.example.com/NNLR')
    expect(qr.length).toBe(29)
    for (const max of [100, 296, 306, 460]) {
      const box = qrBox(qr, 500, 400, max)
      expect(Number.isInteger(box.module) && Number.isInteger(box.x) && Number.isInteger(box.y)).toBe(true)
      expect(box.size).toBe(box.module * (29 + 8))
      expect(box.size).toBeLessThanOrEqual(max)
      expect(max - box.size).toBeLessThan(29 + 8)
    }
  })
})
