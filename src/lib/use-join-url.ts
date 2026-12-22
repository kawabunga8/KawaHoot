'use client'

import { useEffect, useState } from 'react'

// Join address shown in the lobby. Falls back to the Vercel domain if the lookup fails.
export function useJoinUrl() {
  const [joinUrl, setJoinUrl] = useState('kawahoot.vercel.app')

  useEffect(() => {
    let cancelled = false
    fetch('/api/join-url')
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d?.display) setJoinUrl(d.display) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  return joinUrl
}
