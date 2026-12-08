import {
  bundleShareHash,
  parseBundleShare,
  type TBundleSnapshot,
  type TPortfolioBundle,
  type TSavedPortfolio
} from '@yearn/wallet-ui/portfolioBundles'

export function readBundleLink(value: string): TBundleSnapshot | null {
  const url = URL.parse(value.trim())
  if (!url || !['https:', 'http:'].includes(url.protocol)) return null
  const shared = new URLSearchParams(url.hash.slice(1)).get('bundle')
  return shared ? parseBundleShare(shared) : null
}

export function bundleRecapPath(bundle: TBundleSnapshot): string {
  return '/#' + bundleShareHash(bundle)
}

export function saveBundleToPortfolio(portfolio: TSavedPortfolio, bundle: TPortfolioBundle): TSavedPortfolio {
  return {
    ...portfolio,
    wallets: [
      ...new Set([...bundle.wallets.filter((wallet) => !portfolio.wallets.includes(wallet)), ...portfolio.wallets])
    ],
    bundles: portfolio.bundles.some(({ id }) => id === bundle.id)
      ? portfolio.bundles.map((item) => (item.id === bundle.id ? bundle : item))
      : [...portfolio.bundles, bundle]
  }
}
