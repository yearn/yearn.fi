import { init, track } from '@plausible-analytics/tracker'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@plausible-analytics/tracker', () => ({ init: vi.fn(), track: vi.fn() }))

describe('Wrapped analytics', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_PLAUSIBLE_DOMAIN', '')
    vi.stubEnv('NEXT_PUBLIC_PLAUSIBLE_TRACK_LOCALHOST', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('initializes once and only counts changes between screens', async () => {
    const origin = 'https://wrapped.yearn.fi'
    vi.stubGlobal('window', { location: new URL(origin + '/?address=0x123&name=alice.eth#bundle=secret') })
    const { trackWrappedPage } = await import('@wrapped/lib/analytics')
    trackWrappedPage('/')
    trackWrappedPage('/')
    trackWrappedPage('/recap')
    trackWrappedPage('/recap')
    trackWrappedPage('/shared')
    trackWrappedPage('/')

    expect(init).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        domain: 'yearn.fi',
        autoCapturePageviews: false,
        captureOnLocalhost: false,
        bindToWindow: false
      })
    )
    expect(vi.mocked(track).mock.calls).toEqual(
      ['/', '/recap', '/shared', '/'].map((path) => ['pageview', { url: origin + path }])
    )
  })

  it('only retains fixed page URLs and protocol fields for pageviews and subsequent engagement', async () => {
    const origin = 'https://wrapped.yearn.fi'
    vi.stubGlobal('window', { location: new URL(origin + '/s/private-id') })
    const { trackWrappedPage } = await import('@wrapped/lib/analytics')
    trackWrappedPage('/shared')
    const transform = vi.mocked(init).mock.calls[0]![0].transformRequest!
    const safe = { n: 'pageview', u: origin + '/shared', d: 'yearn.fi', v: 36 }
    expect(transform({ ...safe, r: origin + '/?address=0x123', p: { name: 'alice.eth' }, extra: 'private' })).toEqual(
      safe
    )
    expect(transform({ ...safe, n: 'wallet_connected' })).toBeNull()
    expect(transform({ ...safe, u: origin + '/s/private-id' })).toBeNull()
    expect(transform({ ...safe, u: origin + '/?address=0x123&name=alice.eth#recap=private' })).toBeNull()
  })

  it.each(['http://localhost:3006', 'http://127.0.0.1:3006', 'https://preview.vercel.app'])(
    'skips %s by default',
    async (url) => {
      vi.stubGlobal('window', { location: new URL(url) })
      const { trackWrappedPage } = await import('@wrapped/lib/analytics')
      trackWrappedPage('/')
      expect(init).not.toHaveBeenCalled()
      expect(track).not.toHaveBeenCalled()
    }
  )

  it('supports an explicit test site and local opt-in', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAUSIBLE_DOMAIN', ' wrapped.example ')
    vi.stubEnv('NEXT_PUBLIC_PLAUSIBLE_TRACK_LOCALHOST', 'true')
    vi.stubGlobal('window', { location: new URL('http://127.0.0.1:3006/') })
    const { trackWrappedPage } = await import('@wrapped/lib/analytics')
    trackWrappedPage('/')
    expect(init).toHaveBeenCalledWith(expect.objectContaining({ domain: 'wrapped.example', captureOnLocalhost: true }))
  })
})
