import { createBrowserClient } from '@supabase/ssr'
import { AUTH_COOKIE_OPTIONS } from './cookie'
import { GAME_HEADER } from './game-header'

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/

// When Supabase runs locally (127.0.0.1) and this page was opened from another
// device (a student at http://<laptop-ip>:3008), "127.0.0.1" would point at the
// student's own device. Route those browsers through the Next.js proxy at
// /supabase instead (see rewrites in next.config.ts). On the teacher's own
// machine, or with a cloud Supabase URL, nothing changes.
function browserSupabaseUrl() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  if (typeof window === 'undefined') return url
  try {
    const isLocalSupabase = LOOPBACK.test(new URL(url).hostname)
    const isRemoteViewer = !LOOPBACK.test(window.location.hostname)
    if (isLocalSupabase && isRemoteViewer) return `${window.location.origin}/supabase`
  } catch {}
  return url
}

// Pass gameId on pages that play or show one game. Players have no session, so the
// database only lets them read the game named in this header (see
// 20260927120000_scope_game_reads_to_one_game.sql); without it, anonymous reads of
// games, players, teams and answers return nothing.
export function createClient(gameId?: string) {
  return createBrowserClient(
    browserSupabaseUrl(),
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY!,
    gameId
      ? { cookieOptions: AUTH_COOKIE_OPTIONS, isSingleton: false, global: { headers: { [GAME_HEADER]: gameId } } }
      : { cookieOptions: AUTH_COOKIE_OPTIONS }
  )
}
