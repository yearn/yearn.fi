import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/server/holdings/bundleGrowth'
import { acquireBundleGrowthSlot } from '@/server/holdings/bundleGrowthConcurrency'
import { MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

const mocks = vi.hoisted(() => ({
  getHoldingsBundleGrowth: vi.fn(),
  getHoldingsRedisClient: vi.fn()
}))

vi.mock('@/server/lib/holdings/services/pnlSimple', () => mocks)
vi.mock('@/server/lib/holdings/storage/redis', () => mocks)

function makeRequest(body: string): Request {
  return new Request('https://yearn.test/api/holdings/bundle-growth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  })
}

function addresses(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `0x${(index + 1).toString(16).padStart(40, '0')}`)
}

describe('POST bundle growth', () => {
  beforeEach(() => {
    vi.stubEnv('ENVIO_GRAPHQL_URL', 'https://indexer.test')
    mocks.getHoldingsBundleGrowth.mockReset().mockResolvedValue({ growth: {} })
    mocks.getHoldingsRedisClient.mockReset().mockReturnValue(null)
  })

  afterEach(() => vi.unstubAllEnvs())

  it('rejects more than the supported number of wallets before loading any positions', async () => {
    const response = await POST(makeRequest(JSON.stringify({ addresses: addresses(MAX_BUNDLE_WALLETS + 1) })))

    expect(response.status).toBe(400)
    expect(mocks.getHoldingsBundleGrowth).not.toHaveBeenCalled()
  })

  it('bounds the streamed request body regardless of the address count', async () => {
    const response = await POST(makeRequest(JSON.stringify({ addresses: addresses(1), padding: ' '.repeat(4096) })))

    expect(response.status).toBe(413)
    expect(mocks.getHoldingsBundleGrowth).not.toHaveBeenCalled()
  })

  it('accepts the supported number of wallets and preserves the requested timeframe', async () => {
    const wallets = addresses(MAX_BUNDLE_WALLETS)
    const response = await POST(makeRequest(JSON.stringify({ addresses: wallets.toReversed(), timeframe: 'all' })))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ addresses: wallets })
    expect(mocks.getHoldingsBundleGrowth).toHaveBeenCalledExactlyOnceWith(wallets, 'all', undefined)
  })

  it('returns busy before wallet work when the worker is full and admits work after release', async () => {
    const request = () => makeRequest(JSON.stringify({ addresses: addresses(1) }))
    const slots = await Promise.all(Array.from({ length: 4 }, () => acquireBundleGrowthSlot()))
    try {
      expect(slots.every(Boolean)).toBe(true)
      const rejected = await POST(request())
      expect(rejected.status).toBe(429)
      expect(rejected.headers.get('Retry-After')).toBe('5')
      expect(mocks.getHoldingsBundleGrowth).not.toHaveBeenCalled()
    } finally {
      await Promise.all(slots.map((release) => release?.()))
    }
    expect((await POST(request())).status).toBe(200)
  })

  it('respects a full shared pool before starting a calculation', async () => {
    const client = { eval: vi.fn().mockResolvedValue(0), zrem: vi.fn() }
    mocks.getHoldingsRedisClient.mockReturnValue(client)

    expect((await POST(makeRequest(JSON.stringify({ addresses: addresses(1) })))).status).toBe(429)
    expect(mocks.getHoldingsBundleGrowth).not.toHaveBeenCalled()
    expect(client.zrem).not.toHaveBeenCalled()
  })

  it('releases its own shared lease even if wallet work fails', async () => {
    const client = { eval: vi.fn().mockResolvedValue(1), zrem: vi.fn().mockResolvedValue(1) }
    mocks.getHoldingsRedisClient.mockReturnValue(client)
    mocks.getHoldingsBundleGrowth.mockRejectedValue(new Error('Fixture calculation failure'))

    expect((await POST(makeRequest(JSON.stringify({ addresses: addresses(1) })))).status).toBe(502)
    const [, [key], [timestamp, ttl, limit, token]] = client.eval.mock.calls[0]
    expect(timestamp).toBeGreaterThan(0)
    expect(ttl).toBeGreaterThan(0)
    expect(limit).toBe(16)
    expect(client.zrem).toHaveBeenCalledExactlyOnceWith(key, token)
  })

  it('uses the local limit when optional Redis is unavailable', async () => {
    const client = { eval: vi.fn().mockRejectedValue(new Error('Fixture Redis failure')) }
    mocks.getHoldingsRedisClient.mockReturnValue(client)

    expect((await POST(makeRequest(JSON.stringify({ addresses: addresses(1) })))).status).toBe(200)
    expect(mocks.getHoldingsBundleGrowth).toHaveBeenCalledOnce()
  })
})
