import { recapHref, xShareUrl } from '@wrapped/lib/shareLayout'
import { parseBundleShare } from '@yearn/wallet-ui/portfolioBundles'
import { describe, expect, it } from 'vitest'

describe('shared recap URLs', () => {
  const address = '0xFe54B5fDA2FF1d4Ed32627B4cD861B6dd2A92bDD'
  const wallet = { address: address.toLowerCase() }

  it('copies the profile URL and links to the first slide of the same wallet story', () => {
    expect(recapHref(wallet, { profile: true })).toBe(`/?address=${address}&view=true`)
    expect(recapHref(wallet)).toBe(`/?address=${address}`)
  })

  it('keeps a named bundle available in both views', () => {
    const wallets = [wallet.address, '0x510b5ed1521a8306998c2cedf8078abe2a154d77']
    const bundle = { address: 'bundle-growth:test', addresses: wallets }
    const profile = new URL(recapHref(bundle, { profile: true, bundleName: 'My bundle' }), 'https://wrapped.yearn.fi')
    const bundleParam = new URLSearchParams(profile.hash.slice(1)).get('bundle')
    expect(profile.search).toBe('?view=true')
    expect(parseBundleShare(bundleParam!)).toEqual({ name: 'My bundle', wallets })
    expect(recapHref(bundle, { bundleName: 'My bundle' })).toBe(`/${profile.hash}`)
    expect(new URL(xShareUrl(profile)).searchParams.get('url')).toBe(profile.href)
  })

  it('passes the wallet profile URL to the X composer', () => {
    const profile = new URL(recapHref(wallet, { profile: true }), 'https://wrapped.yearn.fi')
    const intent = new URL(xShareUrl(profile))
    expect(intent.origin + intent.pathname).toBe('https://x.com/intent/post')
    expect(intent.searchParams.get('text')).toBe('My Yearn Wrapped')
    expect(intent.searchParams.get('url')).toBe(`https://wrapped.yearn.fi/?address=${address}&view=true`)
  })
})
