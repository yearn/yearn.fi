import { bundleRecapPath, readBundleLink, saveBundleToPortfolio } from '@wrapped/lib/bundlePicker'
import {
  createBundleShareUrl,
  parseSavedPortfolio,
  type TPortfolioBundle,
  type TSavedPortfolio
} from '@yearn/wallet-ui/portfolioBundles'
import { describe, expect, it } from 'vitest'

const first = '0x1111111111111111111111111111111111111111'
const second = '0x2222222222222222222222222222222222222222'
const saved = { id: 'a', name: 'My vault wallets', wallets: [first] } as const
const bundle = { ...saved, wallets: [...saved.wallets] }

describe('Wrapped bundle picker', () => {
  it('imports both Yearn Portfolio and Wrapped share links without following the pasted URL', () => {
    expect(readBundleLink(createBundleShareUrl('https://yearn.fi', bundle))).toEqual({
      name: bundle.name,
      wallets: bundle.wallets
    })
    const wrapped = new URL(bundleRecapPath(bundle), 'https://wrapped.example')
    expect(readBundleLink(wrapped.href)).toEqual({ name: bundle.name, wallets: bundle.wallets })
    expect(readBundleLink(wrapped.href.replace('https:', 'ftp:'))).toBeNull()
    expect(readBundleLink('https://yearn.fi/portfolio#bundle=invalid')).toBeNull()
  })

  it('saves a new bundle without overwriting existing bundles or wallet labels', () => {
    const existing: TSavedPortfolio = { bundles: [bundle], wallets: [first], walletNames: { [first]: 'Main wallet' } }
    const added: TPortfolioBundle = { id: 'b', name: 'New bundle', wallets: [first, second] }
    const next = saveBundleToPortfolio(existing, added)
    expect(parseSavedPortfolio(JSON.stringify(next))).toEqual({
      bundles: [bundle, added],
      wallets: [second, first],
      walletNames: existing.walletNames
    })
  })

  it('renames and edits a saved bundle without duplicating it or removing wallets from the library', () => {
    const existing: TSavedPortfolio = { bundles: [bundle], wallets: [first], walletNames: { [first]: 'Main wallet' } }
    const edited: TPortfolioBundle = { ...bundle, name: 'Renamed', wallets: [second] }
    expect(saveBundleToPortfolio(existing, edited)).toEqual({
      bundles: [edited],
      wallets: [second, first],
      walletNames: existing.walletNames
    })
  })
})
