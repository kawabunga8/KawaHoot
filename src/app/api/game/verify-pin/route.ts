import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { rateLimit } from '@/lib/rate-limit'

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, 'verify-pin', 20, 5 * 60 * 1000)
  if (limited) return limited

  const pin = req.nextUrl.searchParams.get('pin')
  if (!pin || !/^\d{6}$/.test(pin)) return NextResponse.json({ valid: false })

  // Service role: anonymous sessions can't search games by PIN (see join/route.ts)
  const admin = createAdminClient()
  const { data } = await admin
    .from('games')
    .select('id, status, mode')
    .eq('pin', pin)
    .in('status', ['waiting', 'question', 'answer_reveal', 'leaderboard'])
    .single()

  if (!data) return NextResponse.json({ valid: false })

  // Use admin client to bypass any RLS when reading pre-registered players
  const { data: players } = await admin
    .from('players')
    .select('id, nickname')
    .eq('game_id', data.id)
    .eq('is_pre_registered', true)
    .eq('is_claimed', false)
    .order('nickname')
  const roster = players || []

  return NextResponse.json({ valid: true, gameId: data.id, mode: data.mode, roster })
}
