import { GET } from '@wrapped/app/api/performance/route'
import { demo } from '@wrapped/test/fixtures/recap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/recap', () => ({
  fetchRecap: vi.fn(async () => ({ ...demo, period: { ...demo.period, end: '2026-11-21' } }))
}))
const address = demo.address
const snapshot = (date: string, partial = false) => ({
  address,
  date,
  summary: { totalUsdValue: 999, missingMetadata: 0, missingPps: 0, missingPrice: partial ? 1 : 0 },
  vaults: [
    {
      chainId: 1,
      vaultAddress: '0x1111111111111111111111111111111111111111',
      usdValue: partial ? null : 999,
      status: partial ? 'missing_price' : 'ok',
      metadata: { symbol: 'USDC' }
    }
  ]
})
describe('live performance proxy', () => {
  beforeEach(() =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL) => {
        if (url.pathname.endsWith('breakdown'))
          return Response.json(snapshot(url.searchParams.get('date')!, url.searchParams.get('date') === '2026-11-21'))
        if (url.pathname.endsWith('protocol-return/history'))
          return Response.json({
            address,
            summary: { isComplete: true, totalVaults: 0 },
            dataPoints: [],
            familySeries: []
          })
        return Response.json({
          address,
          dataPoints: [
            { date: '2026-11-19', value: 0, coverage: 'complete' },
            { date: '2026-11-20', value: 0, coverage: 'unavailable' },
            { date: '2026-11-21', value: 999, coverage: 'partial' }
          ]
        })
      })
    )
  )
  afterEach(() => vi.unstubAllGlobals())
  it('rejects ambiguous and invalid wallet inputs before source reads', async () => {
    expect((await GET(new Request('http://localhost/api/performance?address=bad'))).status).toBe(400)
    expect(
      (await GET(new Request(`http://localhost/api/performance?address=${address}&address=${address}`))).status
    ).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('preserves partial daily balances and distinguishes unavailable balances from zero', async () => {
    const result = await GET(new Request(`http://localhost/api/performance?address=${address}`))
    expect(result.status).toBe(200)
    expect(result.headers.get('Cache-Control')).toContain('no-store')
    const json = await result.json()
    expect(json.snapshots.find((s: { date: string }) => s.date === '2026-11-21').totalUsd).toBeNull()
    expect(json.balance).toEqual([
      { date: '2026-11-19', value: 0, coverage: 'complete' },
      { date: '2026-11-20', value: null, coverage: 'unavailable' },
      { date: '2026-11-21', value: 999, coverage: 'partial' }
    ])
    expect(json.issues.length).toBeGreaterThan(0)
  })
  it('isolates failed or mismatched sources without any mock fallback', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ address: '0x1111111111111111111111111111111111111111' }))
    const json = await (await GET(new Request(`http://localhost/api/performance?address=${address}`))).json()
    expect(json.snapshots).toEqual([])
    expect(json.families).toEqual([])
    expect(json.balance).toEqual([])
    expect(json.issues).toHaveLength(6)
  })
})
