import type {
  TPortfolioBreakdownResponse,
  TPortfolioBreakdownVault,
  TPortfolioHistoryDenomination
} from '@pages/portfolio/types/api'
import { type Address, isAddress, zeroAddress } from 'viem'
import type { TCoveredHoldingsHistory, TWalletHistoryCoverage } from '@/types/holdingsHistory'
import { MAX_BUNDLE_NAME_LENGTH, MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

export function normalizeSavedWallet(value: string): Address | null {
  return isAddress(value, { strict: false }) && value !== zeroAddress ? (value.toLowerCase() as Address) : null
}

export function prependNewWallets(wallets: Address[], additions: Address[]): Address[] {
  const existing = new Set(wallets)
  const newWallets = [...new Set(additions)].filter((wallet) => !existing.has(wallet))
  return newWallets.length ? [...newWallets, ...wallets] : wallets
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
export type TWalletNames = Partial<Record<Address, string>>
export type TSavedPortfolio = { wallets: Address[]; walletNames: TWalletNames; bundles: TPortfolioBundle[] }
export type TBundleSnapshot = Pick<TPortfolioBundle, 'name' | 'wallets'>
const MAX_BUNDLE_SHARE_LENGTH = 2048

export function createBundleShareUrl(origin: string, { name, wallets }: TBundleSnapshot): string {
  const url = new URL('/portfolio', origin)
  url.hash = new URLSearchParams({ bundle: JSON.stringify({ version: 1, name, wallets }) }).toString()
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

type TPositionValue = { address: string; value: number | null }
type TVaultPosition = {
  chainId: number
  vaultAddress: string
  symbol?: string
  shares: bigint
  decimals?: number
  wallets: TPositionValue[]
}

export function sumKnownValues(values: Array<number | null>): number | null {
  const known = values.filter((value) => value !== null)
  return known.length ? known.reduce((total, value) => total + value, 0) : null
}

export function combineWalletPositions(snapshots: Array<TPortfolioBreakdownResponse | undefined>, date: string) {
  const forDate = snapshots.filter((snapshot): snapshot is TPortfolioBreakdownResponse => snapshot?.date === date)
  const byVault = new Map<string, TVaultPosition>()
  const fullyValuedWallets = forDate.filter(
    (snapshot) =>
      !snapshot.summary.hasIncompleteShares &&
      snapshot.vaults.every((vault) => vault.status === 'ok' && vault.usdValue !== null)
  ).length
  const knownValues = forDate.map((snapshot) => {
    const addPosition = (vault: TPortfolioBreakdownVault) => {
      const vaultAddress = vault.vaultAddress.toLowerCase()
      const key = `${vault.chainId}:${vaultAddress}`
      const position = byVault.get(key) ?? { chainId: vault.chainId, vaultAddress, shares: 0n, wallets: [] }
      const value = vault.status === 'ok' ? vault.usdValue : null
      position.symbol ??= vault.metadata?.symbol
      position.decimals ??= vault.metadata?.decimals
      position.shares += BigInt(vault.shares)
      position.wallets.push({ address: snapshot.address, value })
      byVault.set(key, position)
      return value
    }
    snapshot.hiddenVaults?.forEach((vault) => {
      addPosition(vault)
    })
    const values = snapshot.vaults.map(addPosition)
    return values.length === 0 && !snapshot.summary.hasIncompleteShares ? 0 : sumKnownValues(values)
  })
  const rows = [...byVault.values()]
    .map((position) => ({ ...position, value: sumKnownValues(position.wallets.map(({ value }) => value)) }))
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))

  return { rows, value: sumKnownValues(knownValues), fullyValuedWallets }
}

export function combineWalletHistory(histories: Array<TCoveredHoldingsHistory | undefined>, latestDate: string) {
  const days = histories.map((history) => new Map(history?.dataPoints.map((point) => [point.date, point])))
  const dates = [...new Set(days.flatMap((byDate) => [...byDate.keys()]))].filter((date) => date <= latestDate).sort()

  return dates.map((date) => ({
    date,
    value: sumKnownValues(days.map((byDate) => byDate.get(date)?.value ?? null))
  }))
}

export type TChartBreakdownPoint = {
  date: string
  denomination: TPortfolioHistoryDenomination
  value: number
  wallets: { address: Address; value: number | null; coverage: TWalletHistoryCoverage }[]
}

export function combineChartWalletBreakdowns(
  point: TChartBreakdownPoint,
  snapshots: Array<TPortfolioBreakdownResponse | undefined>
) {
  const valuesByWallet = new Map(point.wallets.map(({ address, value }) => [address.toLowerCase(), value]))
  const matched = snapshots.flatMap((snapshot) => {
    if (!snapshot || snapshot.date !== point.date) return []
    const address = snapshot.address.toLowerCase()
    const expected = valuesByWallet.get(address)
    if (expected == null) return []
    const rate = point.denomination === 'usd' ? 1 : (snapshot.ethPriceUsd ?? 0)
    const usd = snapshot.vaults.reduce((total, vault) => total + (vault.status === 'ok' ? (vault.usdValue ?? 0) : 0), 0)
    if (usd > 0 && !(rate > 0)) return []
    const value = usd === 0 ? 0 : usd / rate
    // Chart history can outlive upstream changes. Never attribute a different subtotal to that point.
    if (!Number.isFinite(value) || Math.abs(value - expected) > 1e-10 * Math.max(1, Math.abs(expected))) return []
    return [{ snapshot: { ...snapshot, address, hiddenVaults: undefined }, rate }]
  })
  const rates = new Map(matched.map(({ snapshot, rate }) => [snapshot.address, rate]))
  const combined = combineWalletPositions(
    matched.map(({ snapshot }) => snapshot),
    point.date
  )
  return {
    hasMismatch: matched.length < snapshots.filter(Boolean).length,
    rows: combined.rows
      .map((row) => {
        const wallets = row.wallets.map(({ address, value }) => {
          const rate = rates.get(address) ?? 0
          return { address, value: value === 0 ? 0 : value === null || rate <= 0 ? null : value / rate }
        })
        return { ...row, wallets, value: sumKnownValues(wallets.map(({ value }) => value)) }
      })
      .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  }
}
