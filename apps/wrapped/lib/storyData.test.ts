import { demo } from '@wrapped/lib/demo'
import { loadBundleStoryData, loadStoryData, NoHistory } from '@wrapped/lib/storyData'
import type { TLivePerformance, TVaultIdentity } from '@yearn/wrapped-contract'
import { afterEach, describe, expect, it, vi } from 'vitest'

const identity: TVaultIdentity = {
  chainId: 1,
  address: demo.vaults[0]!.address,
  name: 'Test vault',
  assetSymbol: 'TEST',
  logo: 'https://assets.example/token/logo-128.png',
  chainLogo: 'https://assets.example/chain/logo-32.png'
}
const performance: TLivePerformance = {
  address: demo.address,
  generatedAt: demo.generatedAt,
  end: demo.period.end,
  issues: ['One vault has no verified return.'],
  snapshots: [],
  balance: [],
  families: [
    {
      ...identity,
      label: 'Test vault',
      returnPct: null,
      drawdown: null,
      contributionPp: null,
      baselineDate: null,
      endDate: null,
      points: []
    }
  ]
}
describe('prepared slideshow data', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('posts canonical wallet members and rejects a recap for a different bundle', async () => {
    const wallets = ['0x2222222222222222222222222222222222222222', '0x1111111111111111111111111111111111111111']
    const address = `bundle-growth:v1:${'c'.repeat(64)}`
    const fetcher = vi.fn(async () =>
      Response.json({
        payload: { ...demo, address, addresses: wallets },
        performance: { ...performance, address },
        identities: []
      })
    )
    vi.stubGlobal('fetch', fetcher)
    const notRequested = '0x3333333333333333333333333333333333333333'
    fetcher.mockResolvedValueOnce(
      Response.json({
        payload: { ...demo, address, addresses: [wallets[0], notRequested] },
        performance: { ...performance, address },
        identities: []
      })
    )
    await expect(loadBundleStoryData([...wallets, wallets[0]!], new AbortController().signal, 'UTC')).rejects.toThrow(
      'did not match the requested bundle'
    )
    const result = await loadBundleStoryData(wallets, new AbortController().signal, 'UTC')
    expect(result.payload.addresses).toEqual(wallets.toSorted())
    expect(fetcher).toHaveBeenCalledWith(
      '/api/recap',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ addresses: wallets.toSorted(), timeZone: 'UTC' })
      })
    )
  })
  it('loads a verified story with one request and leaves logo downloads to the browser', async () => {
    const fetcher = vi.fn(async () => Response.json({ payload: demo, identities: [identity] }))
    vi.stubGlobal('fetch', fetcher)
    const signal = new AbortController().signal
    const story = await loadStoryData(demo.address, signal, 'Asia/Kathmandu')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('timeZone=Asia%2FKathmandu'), {
      signal,
      cache: 'no-store'
    })
    expect(story.vaultData.identities).toEqual([identity])
    expect(story.payload).toEqual(demo)
  })
  it('distinguishes missing history from outages and rejects mismatched wallets', async () => {
    const signal = new AbortController().signal
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ payload: demo, identities: [] }))
    )
    await expect(loadStoryData(demo.address, signal)).rejects.toBeInstanceOf(NoHistory)
    await expect(loadStoryData(demo.address, signal)).rejects.toThrow('retry')
    await expect(loadStoryData(identity.address, signal)).rejects.toThrow('did not match')
  })
})
