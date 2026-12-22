import os from 'os'

export const dynamic = 'force-dynamic'

// Tells the host/display screens what address students should type.
// Deployed: the real domain. Running locally: this laptop's Wi-Fi IPv4 + port,
// because "localhost" only works on the teacher's own machine.
export async function GET(req: Request) {
  const host = req.headers.get('host') ?? ''
  const [hostname, port = '3000'] = host.split(':')

  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname)) {
    return Response.json({ display: host, local: false })
  }

  const nets = os.networkInterfaces()
  const candidates = [...(nets.en0 ?? []), ...Object.values(nets).flat()]
  const ip = candidates.find(
    (n) => n && (n.family === 'IPv4' || (n.family as unknown) === 4) && !n.internal
  )?.address

  return Response.json({ display: ip ? `${ip}:${port}` : host, local: true })
}
