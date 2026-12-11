import { type Address, isAddress, zeroAddress } from 'viem'

export const PORTFOLIO_BUNDLE_STORAGE_KEY = 'yearn.fi/saved-portfolio-wallets'
export const MAX_BUNDLE_WALLETS = 20
export const MAX_BUNDLE_NAME_LENGTH = 64
const MAX_BUNDLE_SHARE_LENGTH = 2048

export function normalizeSavedWallet(value: string): Address | null {
  return isAddress(value, { strict: false }) && value !== zeroAddress ? (value.toLowerCase() as Address) : null
}

function normalizeWalletEntries(entries: unknown): Address[] {
  if (!Array.isArray(entries)) return []
  return [
    ...new Set(
      entries.flatMap((entry: unknown) => (typeof entry === 'string' ? (normalizeSavedWallet(entry) ?? []) : []))
    )
  ]
}

export function parseSavedWallets(value: string | null): Address[] {
  try {
    return normalizeWalletEntries(JSON.parse(value ?? '[]'))
  } catch {
    return []
  }
}

export type TPortfolioBundle = { id: string; name: string; wallets: Address[] }
export type TBundleSnapshot = Pick<TPortfolioBundle, 'name' | 'wallets'>
export type TWalletNames = Partial<Record<Address, string>>
export type TSavedPortfolio = { wallets: Address[]; walletNames: TWalletNames; bundles: TPortfolioBundle[] }

export function bundleShareHash({ name, wallets }: TBundleSnapshot): string {
  return new URLSearchParams({ bundle: JSON.stringify({ version: 1, name, wallets }) }).toString()
}

export function createBundleShareUrl(origin: string, bundle: TBundleSnapshot): string {
  const url = new URL('/portfolio', origin)
  url.hash = bundleShareHash(bundle)
  return url.href
}

export function parseBundleShare(value: string): TBundleSnapshot | null {
  if (value.length > MAX_BUNDLE_SHARE_LENGTH) return null
  try {
    const { version, name, wallets } = JSON.parse(value)
    if (
      version !== 1 ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > MAX_BUNDLE_NAME_LENGTH ||
      !Array.isArray(wallets) ||
      !wallets.length ||
      wallets.length > MAX_BUNDLE_WALLETS
    ) {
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

function normalizeBundleEntries(entries: unknown): TPortfolioBundle[] {
  if (!Array.isArray(entries)) return []
  return entries.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return []
    const { id, name, wallets } = entry as Partial<TPortfolioBundle>
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() || !Array.isArray(wallets)) return []
    const addresses = normalizeWalletEntries(wallets)
    return addresses.length || !wallets.length ? [{ id, name: name.trim(), wallets: addresses }] : []
  })
}

export function parseSavedPortfolio(value: string | null): TSavedPortfolio {
  try {
    const entries: unknown = JSON.parse(value ?? '[]')
    if (Array.isArray(entries)) {
      const wallets = normalizeWalletEntries(entries)
      if (wallets.length) {
        return { wallets, walletNames: {}, bundles: [{ id: 'saved-wallets', name: 'Saved wallets', wallets }] }
      }
      const bundles = normalizeBundleEntries(entries)
      return { wallets: [...new Set(bundles.flatMap(({ wallets }) => wallets))], walletNames: {}, bundles }
    }
    if (entries && typeof entries === 'object') {
      const { wallets, bundles, walletNames } = entries as Partial<TSavedPortfolio>
      const addresses = normalizeWalletEntries(wallets)
      const names = new Map(
        Object.entries(walletNames ?? {}).flatMap(([address, name]) => {
          const wallet = normalizeSavedWallet(address)
          return wallet && typeof name === 'string' && name.trim() ? [[wallet, name.trim().slice(0, 64)] as const] : []
        })
      )
      return {
        wallets: addresses,
        walletNames: Object.fromEntries(
          addresses.flatMap((wallet) => {
            const name = names.get(wallet)
            return name ? [[wallet, name]] : []
          })
        ),
        bundles: normalizeBundleEntries(bundles)
      }
    }
  } catch {}
  return { wallets: [], walletNames: {}, bundles: [] }
}

export function parsePortfolioBundles(value: string | null): TPortfolioBundle[] {
  return parseSavedPortfolio(value).bundles
}
