import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, parseUtcDateParam } from '@/server/holdings/breakdown'

const TEST_ADDRESS = '0x2222222222222222222222222222222222222222'

const { getHoldingsBreakdownMock } = vi.hoisted(() => ({
  getHoldingsBreakdownMock: vi.fn()
}))

vi.mock('@/server/lib/holdings', () => ({
  getHoldingsBreakdown: getHoldingsBreakdownMock
}))

vi.mock('@/server/lib/holdings/services/settledHoldingsContext', () => ({
  getLatestSettledHoldingsDayTimestamp: () => Date.UTC(2026, 1, 28) / 1000
}))

function createRequest(query: Record<string, string>): Request {
  return new Request(`https://yearn.fi/api/holdings/breakdown?${new URLSearchParams(query)}`)
}

describe('parseUtcDateParam', () => {
  it('parses valid UTC dates', () => {
    expect(parseUtcDateParam('2026-02-28')).toBe(Math.floor(Date.UTC(2026, 1, 28) / 1000))
  })

  it('rejects impossible calendar dates instead of normalizing them', () => {
    expect(parseUtcDateParam('2026-02-31')).toBeNull()
    expect(parseUtcDateParam('2026-13-01')).toBeNull()
    expect(parseUtcDateParam('2026-00-10')).toBeNull()
  })
})

describe('holdings breakdown route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getHoldingsBreakdownMock.mockResolvedValue({
      address: TEST_ADDRESS,
      version: 'all',
      date: '2026-02-28',
      vaults: []
    })
    process.env.ENVIO_GRAPHQL_URL = 'https://envio.example/graphql'
  })

  it('returns private no-store cache headers for wallet-scoped breakdown responses', async () => {
    const response = await GET(createRequest({ address: TEST_ADDRESS }))

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store, max-age=0, must-revalidate')
  })

  it('requests strict pricing and includes the exact ETH conversion for a settled chart date', async () => {
    getHoldingsBreakdownMock.mockResolvedValueOnce({ ethPriceUsd: 3000 })
    const response = await GET(
      createRequest({ address: TEST_ADDRESS, date: '2026-02-28', coverage: '1', denomination: 'eth' })
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ethPriceUsd: 3000 })
    expect(getHoldingsBreakdownMock).toHaveBeenCalledWith(TEST_ADDRESS, Date.UTC(2026, 1, 28) / 1000, false, {
      coverage: true,
      denomination: 'eth'
    })
  })

  it.each([{}, { date: '2026-03-01' }, { date: '2027-01-01' }, { date: '2026-02-28', denomination: 'eur' }])(
    'rejects an invalid strict history request before loading holdings (%j)',
    async (query) => {
      const response = await GET(createRequest({ address: TEST_ADDRESS, coverage: '1', ...query }))

      expect(response.status).toBe(400)
      expect(getHoldingsBreakdownMock).not.toHaveBeenCalled()
    }
  )

  it('leaves the legacy explicit-date valuation unchanged without coverage', async () => {
    const response = await GET(createRequest({ address: TEST_ADDRESS, date: '2026-02-28' }))

    expect(response.status).toBe(200)
    expect(getHoldingsBreakdownMock).toHaveBeenCalledWith(TEST_ADDRESS, Date.UTC(2026, 1, 28) / 1000, false)
  })
})
