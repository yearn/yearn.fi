import { type Address, isAddress, zeroAddress } from 'viem'

export const PORTFOLIO_BUNDLE_STORAGE_KEY = 'yearn.fi/saved-portfolio-wallets'

export function normalizeSavedWallet(value: string): Address | null {
  return isAddress(value, { strict: false }) && value !== zeroAddress ? (value.toLowerCase() as Address) : null
}

export function parseSavedWallets(value: string | null): Address[] {
  try {
    const entries: unknown = JSON.parse(value ?? '[]')
    return Array.isArray(entries)
      ? [
          ...new Set(
            entries.flatMap((entry: unknown) => (typeof entry === 'string' ? (normalizeSavedWallet(entry) ?? []) : []))
          )
        ]
      : []
  } catch {
    return []
  }
}

export type TPortfolioBundle = { id: string; name: string; wallets: Address[] }
export type TBundleSnapshot = Pick<TPortfolioBundle, 'name' | 'wallets'>

export function bundleShareHash({ name, wallets }: TBundleSnapshot): string {
  return new URLSearchParams({ bundle: JSON.stringify({ version: 1, name, wallets }) }).toString()
}

export function createBundleShareUrl(origin: string, bundle: TBundleSnapshot): string {
  const url = new URL('/portfolio', origin)
  url.hash = bundleShareHash(bundle)
  return url.href
}

export function parseBundleShare(value: string): TBundleSnapshot | null {
  try {
    const { version, name, wallets } = JSON.parse(value)
    if (version !== 1 || typeof name !== 'string' || !name.trim() || !Array.isArray(wallets) || !wallets.length) {
      return null
    }
    const addresses = wallets.map((wallet: unknown) =>
      typeof wallet === 'string' ? normalizeSavedWallet(wallet) : null
    )
    if (!addresses.every((address): address is Address => address !== null)) return null
    return { name: name.trim(), wallets: [...new Set(addresses)] }
  } catch {
    return null
  }
}

export function findBundleBySnapshot(bundles: TPortfolioBundle[], { name, wallets }: TBundleSnapshot) {
  const addresses = new Set(wallets)
  return bundles.find(
    (bundle) =>
      bundle.name === name &&
      bundle.wallets.length === addresses.size &&
      bundle.wallets.every((wallet) => addresses.has(wallet))
  )
}

export function parsePortfolioBundles(value: string | null): TPortfolioBundle[] {
  try {
    const entries: unknown = JSON.parse(value ?? '[]')
    if (!Array.isArray(entries)) return []
    const originalWallets = parseSavedWallets(value)
    if (originalWallets.length) return [{ id: 'saved-wallets', name: 'Saved wallets', wallets: originalWallets }]

    return entries.flatMap((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return []
      const { id, name, wallets } = entry as Partial<TPortfolioBundle>
      if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) return []
      const addresses = parseSavedWallets(JSON.stringify(wallets))
      return addresses.length ? [{ id, name: name.trim(), wallets: addresses }] : []
    })
  } catch {
    return []
  }
}
