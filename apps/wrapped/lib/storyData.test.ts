import { loadBundleStoryData, loadStoryData, preloadVaultImages } from '@wrapped/lib/storyData'
import { demo } from '@wrapped/test/fixtures/recap'
import type { TLivePerformance, TVaultIdentity } from '@yearn/wrapped-contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const images: MockImage[] = []
class MockImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  url = ''
  decode = vi.fn(async () => undefined)
  set src(url: string) {
    this.url = url
    if (url) images.push(this)
  }
}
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
const responses = {
  '/api/recap': demo,
  '/api/performance': performance,
  '/api/vault-identities': { vaults: [identity] }
}

describe('prepared slideshow data', () => {
  beforeEach(() => {
    images.length = 0
    vi.stubGlobal('Image', MockImage)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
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
  it('starts all sources together and waits for decoded logos before declaring the story ready', async () => {
    const releases = new Map<string, () => void>()
    const fetcher = vi.fn(
      (url: string) =>
        new Promise<Response>((resolve) => {
          const path = new URL(url, 'http://wrapped').pathname as keyof typeof responses
          releases.set(path, () => resolve(Response.json(responses[path])))
        })
    )
    vi.stubGlobal('fetch', fetcher)
    const done = vi.fn()
    const result = loadStoryData(demo.address, new AbortController().signal, 'Asia/Kathmandu')
    void result.then(done)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(new URL(fetcher.mock.calls[0]![0], 'http://wrapped').searchParams.get('timeZone')).toBe('Asia/Kathmandu')
    expect(new URL(fetcher.mock.calls[0]![0], 'http://wrapped').searchParams.get('highlights')).toBe('1')
    releases.get('/api/vault-identities')!()
    await vi.waitFor(() => expect(images).toHaveLength(3))
    releases.get('/api/recap')!()
    releases.get('/api/performance')!()
    expect(done).not.toHaveBeenCalled()
    images.forEach((image) => {
      image.onload?.()
    })
    const loaded = await result
    expect(loaded.payload).toEqual(demo)
    expect(loaded.vaultData.performance.families[0]!.returnPct).toBeNull()
    expect(Object.values(loaded.vaultData.images)).toEqual([true, true, true])
    expect(loaded.vaultData.identities).toEqual([identity])
  })
  it('decodes a stored wallet story fetched in one request', async () => {
    const payload = { ...demo, source: 'wrapped-snapshot' }
    const json = Response.json({ payload, performance, identities: [] })
    const fetcher = vi.fn(
      async () =>
        new Response(json.body!.pipeThrough(new CompressionStream('gzip')), {
          headers: { 'Content-Type': 'application/gzip' }
        })
    )
    vi.stubGlobal('fetch', fetcher)
    const result = await loadStoryData(demo.address, new AbortController().signal, 'UTC', true)
    expect(result.payload).toEqual(payload)
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      '/api/recap?year=2026&highlights=1&timeZone=UTC&story=1&address=' + demo.address,
      expect.objectContaining({ cache: 'no-store', headers: { Accept: 'application/gzip' } })
    )
  })
  it('deduplicates logos and settles failed downloads without blocking the story', async () => {
    const result = preloadVaultImages([identity, { ...identity, name: 'Same asset' }], new AbortController().signal)
    expect(images).toHaveLength(3)
    images[0]!.onerror?.()
    images.slice(1).forEach((image) => {
      image.onload?.()
    })
    expect(await result).toEqual({
      'https://assets.example/token/logo-32.png': false,
      'https://assets.example/token/logo-128.png': true,
      'https://assets.example/chain/logo-32.png': true
    })
  })
  it('bounds stalled image requests and cancels downloads when the wallet changes', async () => {
    vi.useFakeTimers()
    const result = preloadVaultImages([identity], new AbortController().signal)
    await vi.advanceTimersByTimeAsync(15000)
    expect(Object.values(await result)).toEqual([false, false, false])
    const controller = new AbortController()
    const cancelled = preloadVaultImages([identity], controller.signal)
    const rejection = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    await rejection
    expect(images.every((image) => image.onload === null && image.onerror === null)).toBe(true)
  })
  it('surfaces a failed required source before the slideshow opens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url, 'http://wrapped').pathname as keyof typeof responses
        return path === '/api/performance' ? new Response(null, { status: 503 }) : Response.json(responses[path])
      })
    )
    await expect(loadStoryData(demo.address, new AbortController().signal)).rejects.toThrow(
      'Vault returns could not be loaded.'
    )
    expect(images.every((image) => image.onload === null)).toBe(true)
  })
  it('rejects another wallet or a mismatched reporting period', async () => {
    const fetcher = (override: Partial<TLivePerformance>) =>
      vi.fn(async (url: string) => {
        const path = new URL(url, 'http://wrapped').pathname as keyof typeof responses
        return Response.json(path === '/api/performance' ? { ...performance, ...override } : responses[path])
      })
    vi.stubGlobal('fetch', fetcher({ address: '0x1111111111111111111111111111111111111111' }))
    await expect(loadStoryData(demo.address, new AbortController().signal)).rejects.toThrow('did not match')
    vi.stubGlobal('fetch', fetcher({ end: '2026-01-01' }))
    await expect(loadStoryData(demo.address, new AbortController().signal)).rejects.toThrow('different dates')
    expect(images.every((image) => image.onload === null)).toBe(true)
  })
})
