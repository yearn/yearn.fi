import { afterEach, expect, it, vi } from 'vitest'
import { applyPublicApiBudget } from '@/server/lib/publicApiBudget'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('caps RPC work when the shared datastore is unavailable and resets at the next window', async () => {
  vi.stubEnv('VERCEL', undefined)
  vi.stubEnv('UPSTASH_REDIS_REST_URL_RATE_LIMIT', undefined)
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  const request = new Request('https://yearn.fi/api/optimization/vault-state')
  const headers = { 'Access-Control-Allow-Origin': '*' }

  await expect(applyPublicApiBudget(request, 'optimization-vault-state', headers, 3000)).resolves.toBeUndefined()
  const blocked = await applyPublicApiBudget(request, 'optimization-vault-state', headers)
  expect(blocked?.status).toBe(429)
  expect(blocked?.headers.get('Retry-After')).toBe('60')
  expect(blocked?.headers.get('Access-Control-Allow-Origin')).toBe('*')

  vi.advanceTimersByTime(60_000)
  await expect(applyPublicApiBudget(request, 'optimization-vault-state', headers)).resolves.toBeUndefined()
})
