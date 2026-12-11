import type {
  TPortfolioBreakdownResponse,
  TPortfolioBreakdownVault,
  TPortfolioHistoryDenomination
} from '@pages/portfolio/types/api'
import type { Address } from 'viem'
import type { TCoveredHoldingsHistory, TWalletHistoryCoverage } from '@/types/holdingsHistory'

export {
  createBundleShareUrl,
  findBundleBySnapshot,
  normalizeSavedWallet,
  PORTFOLIO_BUNDLE_STORAGE_KEY,
  parseBundleShare,
  parsePortfolioBundles,
  parseSavedPortfolio,
  parseSavedWallets,
  type TBundleSnapshot,
  type TPortfolioBundle,
  type TSavedPortfolio,
  type TWalletNames
} from '@yearn/wallet-ui/portfolioBundles'

export function prependNewWallets(wallets: Address[], additions: Address[]): Address[] {
  const existing = new Set(wallets)
  const newWallets = [...new Set(additions)].filter((wallet) => !existing.has(wallet))
  return newWallets.length ? [...newWallets, ...wallets] : wallets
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
