import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const ACCOUNT = '0x1111111111111111111111111111111111111111'
const OTHER = '0x2222222222222222222222222222222222222222'

function routeRequest(extra: Record<string, string> = {}): Request {
  const params = new URLSearchParams({
    fromAddress: ACCOUNT,
    chainId: '1',
    tokenIn: OTHER,
    tokenOut: OTHER,
    amountIn: '1',
    ...extra
  })
  return new Request(`https://yearn.fi/api/enso/route?${params}`)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Enso route proxy', () => {
  it.each([
    { receiver: OTHER },
    { routingStrategy: 'delegate' },
    { slippage: '501' },
    { slippage: '10000' },
    { slippage: '-1' },
    { slippage: '1.5' },
    { slippage: '1e3' },
    { slippage: '' }
  ])('rejects %o without calling Enso', async (extra) => {
    const fetchStub = vi.fn()
    vi.stubGlobal('fetch', fetchStub)
    vi.stubEnv('ENSO_API_KEY', 'key')

    const response = await GET(routeRequest(extra))

    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(fetchStub).not.toHaveBeenCalled()
  })

  it.each(['0', '1', '100', '500'])('forwards slippage %s bps up to the UI hard cap', async (slippage) => {
    const fetchStub = vi.fn().mockResolvedValue(Response.json({ tx: {} }))
    vi.stubGlobal('fetch', fetchStub)
    vi.stubEnv('ENSO_API_KEY', 'key')

    const response = await GET(routeRequest({ slippage }))

    expect(response.status).toBe(200)
    expect(new URL(fetchStub.mock.calls[0][0]).searchParams.get('slippage')).toBe(slippage)
  })

  it('pins routingStrategy=router and never caches the quote', async () => {
    const fetchStub = vi.fn().mockResolvedValue(Response.json({ tx: {} }))
    vi.stubGlobal('fetch', fetchStub)
    vi.stubEnv('ENSO_API_KEY', 'key')

    const response = await GET(routeRequest({ receiver: ACCOUNT.toUpperCase().replace('0X', '0x') }))

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('private, no-store')
    expect(new URL(fetchStub.mock.calls[0][0]).searchParams.get('routingStrategy')).toBe('router')
  })

  it('rejects cross-chain requests without calling Enso', async () => {
    const fetchStub = vi.fn()
    vi.stubGlobal('fetch', fetchStub)
    vi.stubEnv('ENSO_API_KEY', 'key')

    const response = await GET(
      routeRequest({ destinationChainId: '8453', receiver: ACCOUNT, routingStrategy: 'router' })
    )
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({ error: 'CrossChainRouteUnavailable' })
    expect(fetchStub).not.toHaveBeenCalled()
  })
})
