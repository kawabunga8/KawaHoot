import { NextRequest, NextResponse } from 'next/server'

// In-memory sliding-window limiter, keyed by route + client IP. KawaHoot runs
// as one long-lived `next dev`/`next start` process (locally, and for
// kawahoot-class), not serverless functions — an in-memory store is correct
// for that deployment model. It would need a shared store (e.g. Postgres) to
// stay correct across multiple instances if this ever moves back to Vercel.
const hits = new Map<string, number[]>()

function clientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  )
}

/**
 * Returns a 429 response if this client has made `limit` or more requests to
 * `routeKey` within `windowMs`, otherwise records this attempt and returns
 * null. Guards the PIN-lookup and join endpoints against brute-forcing the
 * 6-digit PIN space (found in the 2026-09-29 security audit).
 */
export function rateLimit(req: NextRequest, routeKey: string, limit: number, windowMs: number): NextResponse | null {
  const key = `${routeKey}:${clientIp(req)}`
  const now = Date.now()
  const recent = (hits.get(key) || []).filter(t => now - t < windowMs)

  if (recent.length >= limit) {
    return NextResponse.json(
      { success: false, error: 'Too many attempts — please wait a moment and try again' },
      { status: 429 },
    )
  }

  recent.push(now)
  hits.set(key, recent)
  return null
}
