// Runs once when the server starts, before it handles requests.
export async function register() {
  // On Vercel the platform sets x-forwarded-for itself, and the socket is its proxy.
  // Check VERCEL_REGION, which exists only on Vercel's servers: VERCEL itself is also in
  // .env.local (from `vercel env pull`), so testing it would switch this off here too.
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.VERCEL_REGION) {
    const { trustSocketAddress } = await import('@/lib/real-client-address')
    trustSocketAddress()
  }
}
