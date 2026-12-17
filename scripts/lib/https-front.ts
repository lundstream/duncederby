/**
 * A local server behind https and a public-looking name, for the checks that need both: the hosting cookie
 * (`__Host-`, Secure), the exact Origin, and QR codes that hold PUBLIC_URL.
 *
 * The front ends TLS and passes the bytes on untouched, as the real proxy does, so pages, long polling
 * and the WebSocket upgrade all go through it. Its certificate is made anew for every run, signed with a
 * throwaway key that never leaves memory, and only a browser started with `browserArgs` accepts it. The
 * same switches send the name, which is an example.com one, to this machine: nothing leaves it.
 */
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { type AddressInfo, connect } from 'node:net'
import { createServer } from 'node:tls'

const der = (tag: number, ...parts: Uint8Array[]): Buffer => {
  const body = Buffer.concat(parts)
  const n = body.length
  const length = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff]
  return Buffer.concat([Buffer.from([tag, ...length]), body])
}
const seq = (...parts: Uint8Array[]): Buffer => der(0x30, ...parts)
/** ecdsa-with-SHA256 */
const ALGORITHM = seq(der(0x06, Buffer.from('2a8648ce3d040302', 'hex')))
const commonName = (name: string): Buffer => seq(der(0x31, seq(der(0x06, Buffer.from('550403', 'hex')), der(0x0c, Buffer.from(name)))))
const utcTime = (t: Date): Buffer => der(0x17, Buffer.from(`${t.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))
const pem = (label: string, body: Buffer): string =>
  `-----BEGIN ${label}-----\n${body.toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END ${label}-----\n`

/** A self-signed certificate for one day, by hand: Node has no maker of certificates. */
function selfSigned(name: string): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const day = 86_400_000
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    ALGORITHM,
    commonName(name),
    seq(utcTime(new Date(Date.now() - day)), utcTime(new Date(Date.now() + day))),
    commonName(name),
    publicKey.export({ type: 'spki', format: 'der' }),
  )
  const signature = sign('sha256', body, privateKey)
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: pem('CERTIFICATE', seq(body, ALGORITHM, der(0x03, Buffer.from([0]), signature))),
  }
}

export interface HttpsFront {
  port: number
  close(): Promise<void>
}

/** Listens on a free port and passes everything to the plain server. `target` may be set after the start. */
export async function httpsFront(name: string, target: () => number): Promise<HttpsFront> {
  const open = new Set<{ destroy(): unknown }>()
  const server = createServer(selfSigned(name), (socket) => {
    const up = connect(target(), '127.0.0.1')
    for (const s of [socket, up]) {
      open.add(s)
      s.on('error', () => undefined)
      s.on('close', () => {
        open.delete(s)
        socket.destroy()
        up.destroy()
      })
    }
    socket.pipe(up).pipe(socket)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise((resolve) => {
        for (const s of open) s.destroy()
        server.close(() => resolve())
      }),
  }
}

/** Switches for a browser that should find these names on this machine and accept their certificates. */
export function browserArgs(fronts: Readonly<Record<string, HttpsFront>>): string[] {
  const rules = Object.entries(fronts).map(([name, f]) => `MAP ${name}:443 127.0.0.1:${f.port}`)
  return ['--ignore-certificate-errors', `--host-resolver-rules=${rules.join(', ')}`]
}
