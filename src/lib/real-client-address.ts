import http from 'http'
import type { Socket } from 'net'

const PATCHED = Symbol.for('kawahoot.realClientAddress')

// Next.js only fills in x-forwarded-for when the request doesn't already carry one, so
// a device could send a made-up address with every request and never reach the limit in
// rate-limit.ts. KawaHoot is served straight from this laptop with no proxy in front, so
// the socket's address is the real one: overwrite whatever the device claimed.
export function trustSocketAddress() {
  const proto = http.Server.prototype as http.Server & { [PATCHED]?: true }
  if (proto[PATCHED]) return
  proto[PATCHED] = true

  const emit = proto.emit
  proto.emit = function (this: http.Server, event: string | symbol, ...args: unknown[]) {
    if (event === 'request') {
      const req = args[0] as http.IncomingMessage & { socket?: Socket }
      delete req.headers['x-real-ip']
      req.headers['x-forwarded-for'] = req.socket?.remoteAddress ?? 'unknown'
    }
    return emit.apply(this, [event, ...args] as Parameters<typeof emit>)
  } as typeof proto.emit
}
