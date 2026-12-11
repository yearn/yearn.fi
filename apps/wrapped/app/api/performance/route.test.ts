import { GET } from '@wrapped/app/api/performance/route'
import { fetchRecap, RecapError } from '@wrapped/server/recap'
import { demo } from '@wrapped/test/fixtures/recap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/recap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrapped/server/recap')>()),
  fetchRecap: vi.fn(async () => ({ ...demo, period: { ...demo.period, end: '2026-11-21' } }))
}))
const address = demo.address
const performanceRequest = () => new Request(`http://localhost/api/performance?address=${address}`)
const useBlob = (path = '/latest.json') => {
  vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', `https://performance-test.private.blob.vercel-storage.com${path}`)
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-blob-token')
}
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
  beforeEach(() => {
    vi.stubEnv('WRAPPED_SNAPSHOT_DIR', '')
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', '')
    vi.mocked(fetchRecap).mockClear()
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
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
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
  it('uses the live cutoff and performance data when the Blob is unavailable', async () => {
    useBlob()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))

    const result = await GET(performanceRequest())

    expect(result.status).toBe(200)
    expect(fetchRecap).toHaveBeenCalledOnce()
    expect(await result.json()).toMatchObject({
      end: '2026-11-21',
      balance: expect.arrayContaining([{ date: '2026-11-21', value: 999, coverage: 'partial' }])
    })
  })
  it('preserves a healthy snapshot wallet miss without using the live API', async () => {
    useBlob('/snapshot')
    vi.stubEnv('WRAPPED_SNAPSHOT_END', '2026-11-20')
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ through: '2026-11-20' }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))

    expect((await GET(performanceRequest())).status).toBe(404)
    expect(fetchRecap).not.toHaveBeenCalled()
  })
  it('does not use the live API for an invalid snapshot pointer', async () => {
    useBlob()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ version: 1, through: '2026-11-20', digest: 'invalid' }))

    expect((await GET(performanceRequest())).status).toBe(503)
    expect(fetchRecap).not.toHaveBeenCalled()
  })
  it('preserves the live 404 if the wallet has no history during a Blob outage', async () => {
    useBlob()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    const missingWallet = new RecapError('No Yearn history found for this address.', 404)
    vi.mocked(fetchRecap).mockRejectedValueOnce(missingWallet).mockRejectedValueOnce(missingWallet)

    const request = performanceRequest()
    const result = await GET(request)

    expect(result.status).toBe(404)
    expect(await result.json()).toEqual({ error: missingWallet.message })
    expect(fetchRecap).toHaveBeenNthCalledWith(1, address, request.signal)
    expect(fetchRecap).toHaveBeenNthCalledWith(2, address, request.signal, undefined, true)
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('returns governance-only fallback without reading vault performance', async () => {
    useBlob()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    vi.mocked(fetchRecap)
      .mockRejectedValueOnce(new RecapError('No Yearn history found for this address.', 404))
      .mockResolvedValueOnce({
        ...demo,
        vaults: [],
        firstActivity: null,
        highlights: {
          depositChains: [],
          chainBalances: [],
          goTo: null,
          governance: { symbols: [], snapshots: [], rewards: null, ballots: null }
        }
      })

    const result = await GET(performanceRequest())

    expect(result.status).toBe(200)
    expect(fetch).toHaveBeenCalledOnce()
    expect(await result.json()).toEqual({
      address,
      generatedAt: demo.generatedAt,
      end: demo.period.end,
      issues: [],
      snapshots: [],
      balance: [],
      families: []
    })
  })
  it('returns a 503 when the Blob and all live performance inputs are unavailable', async () => {
    useBlob()
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }))

    expect((await GET(performanceRequest())).status).toBe(503)
    expect(fetchRecap).toHaveBeenCalledOnce()
  })
})
