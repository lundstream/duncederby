/**
 * The QR encoder: `qrcode-generator` (MIT, no dependencies of its own), bundled and run in the page; nothing
 * is asked of any service. Only a TV that shows a code loads this file.
 */
import qrcode from 'qrcode-generator'
import type { QrMatrix } from './qr.ts'

/** The code for an address: the smallest version that holds it, with error correction M. */
export function qrMatrix(text: string): QrMatrix {
  const code = qrcode(0, 'M')
  code.addData(text, 'Byte')
  code.make()
  const n = code.getModuleCount()
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => code.isDark(y, x)))
}
