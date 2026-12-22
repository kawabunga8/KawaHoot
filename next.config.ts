import os from 'os'
import type { NextConfig } from 'next'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const isLocalSupabase = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(supabaseUrl)

// This laptop's IPv4 addresses, so student devices on the same Wi-Fi can load the
// dev server (Next.js blocks dev assets for unlisted origins).
const localIps = Object.values(os.networkInterfaces())
  .flat()
  .filter((n) => n && (n.family === 'IPv4' || (n.family as unknown) === 4) && !n.internal)
  .map((n) => n!.address)

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  allowedDevOrigins: localIps,
  // Students' browsers can't reach a local Supabase at 127.0.0.1, so proxy it
  // through this server (used by src/lib/supabase/client.ts).
  async rewrites() {
    if (!isLocalSupabase) return []
    return [{ source: '/supabase/:path*', destination: `${supabaseUrl.replace(/\/$/, '')}/:path*` }]
  },
}

export default nextConfig
