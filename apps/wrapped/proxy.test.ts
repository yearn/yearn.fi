import { proxy } from '@wrapped/proxy'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Wrapped public route limits', () => {
  it('rejects excess traffic across instances without writing addresses or IPs into keys', async () => {
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_URL', 'https://limiter.test')
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', 'test-token')
    vi.stubEnv('VERCEL', '1')
    const store = vi.fn().mockResolvedValue(Response.json({ result: 31 }))
    vi.stubGlobal('fetch', store)
    const response = await proxy(
      new Request('https://wrapped.test/api/recap?address=wallet-id', {
        headers: { 'x-vercel-forwarded-for': '192.0.2.1' }
      })
    )
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    const [, options] = store.mock.lastCall!
    const key = JSON.parse(options.body)[3]
    expect(key).toMatch(/^wrapped:limit:recap:[a-f0-9]{64}$/)
  })
  it('separates the short-link limit from the recap limit', async () => {
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_URL', 'https://limiter.test')
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', 'test-token')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ result: 31 })))
    const response = await proxy(new Request('https://wrapped.test/r/name.eth/mvp'))
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })
  it('requires distributed storage when the recap is launched', async () => {
    vi.stubEnv('WRAPPED_LAUNCHED', '1')
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_URL', '')
    vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', '')
    expect((await proxy(new Request('https://wrapped.test/r/name.eth/mvp'))).status).toBe(503)
  })
})
