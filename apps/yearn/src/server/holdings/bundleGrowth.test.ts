import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/server/holdings/bundleGrowth'
import { MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

const mocks = vi.hoisted(() => ({ getHoldingsBundleGrowth: vi.fn() }))

vi.mock('@/server/lib/holdings/services/pnlSimple', () => mocks)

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
})
