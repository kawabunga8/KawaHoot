import http from 'http'
import type { AddressInfo } from 'net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { trustSocketAddress } from '@/lib/real-client-address'

const from = (ip: string) => new NextRequest('http://localhost/api', { headers: { 'x-forwarded-for': ip } })

afterEach(() => { vi.useRealTimers() })

describe('rate limit', () => {
  it('allows 60 requests per address, then answers 429 until the window passes', async () => {
    vi.useFakeTimers()
    for (let i = 0; i < 60; i++) expect(rateLimit(from('10.0.0.1'), 'a')).toBeNull()
    const blocked = rateLimit(from('10.0.0.1'), 'a')
    expect(blocked?.status).toBe(429)
    expect((await blocked!.json()).error).toMatch(/wait/)
    vi.advanceTimersByTime(5 * 60 * 1000)
    expect(rateLimit(from('10.0.0.1'), 'a')).toBeNull()
  })

  it('counts each address and each route separately', () => {
    for (let i = 0; i < 61; i++) rateLimit(from('10.0.0.2'), 'b')
    expect(rateLimit(from('10.0.0.2'), 'b')?.status).toBe(429)
    expect(rateLimit(from('10.0.0.3'), 'b')).toBeNull()
    expect(rateLimit(from('10.0.0.2'), 'c')).toBeNull()
  })
})

describe('trustSocketAddress', () => {
  it('replaces an address the device made up with its real one', async () => {
    trustSocketAddress()
    const server = http.createServer((req, res) => {
      res.end(JSON.stringify([req.headers['x-forwarded-for'], req.headers['x-real-ip'] ?? null]))
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}`, { headers: { 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '1.2.3.4' } })
    expect(await res.json()).toEqual(['127.0.0.1', null])
    server.close()
  })
})
