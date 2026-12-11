import type { TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import type {
  TBalanceCoverage,
  TLivePerformance,
  TVaultIdentity,
  TWrapped,
  TWrappedHighlights
} from '@yearn/wrapped-contract'
import {
  buildPortfolioGrowthVaultColorMap,
  CONTRIBUTION_COLORS,
  getPortfolioGrowthVaultKey,
  OTHER_COLOR,
  PORTFOLIO_GROWTH_MAX_VAULTS
} from '@yearn/wrapped-contract/growth-contributions'

type TVaultBalanceHistory = NonNullable<TWrappedHighlights['vaultBalances']>

export function vaultsByClosingBalance(breakdown: TStackedTimeline): TStackedTimeline['series'] {
  const closing = breakdown.data.at(-1)
  const balance = (key: string) => {
    const value = closing?.[key]
    return typeof value === 'number' ? value : -Infinity
  }
  return breakdown.series.toSorted((left, right) => {
    const leftBalance = balance(left.key)
    const rightBalance = balance(right.key)
    return leftBalance === rightBalance ? 0 : rightBalance - leftBalance
  })
}

export function buildVaultBalanceBreakdown(
  history: TVaultBalanceHistory | undefined,
  recapVaults: TWrapped['vaults'],
  identities?: TVaultIdentity[]
): { balance: TLivePerformance['balance']; breakdown: TStackedTimeline | null } | null {
  if (!history?.length) return null

  const dates = history.toSorted((a, b) => a.date.localeCompare(b.date))
  const names = new Map(
    recapVaults.map(({ chainId, address, label }) => [getPortfolioGrowthVaultKey(chainId, address), label])
  )
  identities?.forEach(({ chainId, address, name }) => {
    names.set(getPortfolioGrowthVaultKey(chainId, address), name)
  })
  const vaults = new Map<string, { chainId: number; vaultAddress: string; peak: number }>()
  dates.forEach(({ vaults: held }) => {
    held.forEach(({ chainId, address, usd }) => {
      const key = getPortfolioGrowthVaultKey(chainId, address)
      const vault = vaults.get(key)
      const peak = Math.max(vault?.peak ?? 0, usd ?? 0)
      vaults.set(key, { chainId, vaultAddress: address, peak })
    })
  })
  const ordered = [...vaults].sort(([keyA, a], [keyB, b]) => b.peak - a.peak || keyA.localeCompare(keyB))
  const selected = ordered.slice(0, PORTFOLIO_GROWTH_MAX_VAULTS)
  const remainder = ordered.slice(PORTFOLIO_GROWTH_MAX_VAULTS).map(([key]) => key)
  const colors = buildPortfolioGrowthVaultColorMap(selected.map(([, vault]) => vault))
  const otherKey = 'other'
  const series: TStackedTimeline['series'] = selected.map(([key, { vaultAddress }]) => ({
    key,
    label: names.get(key) ?? `${vaultAddress.slice(0, 6)}…${vaultAddress.slice(-4)}`,
    color: colors.get(key) ?? CONTRIBUTION_COLORS[0]
  }))
  if (remainder.length) {
    const other =
      dates
        .at(-1)
        ?.vaults.filter(({ chainId, address }) => remainder.includes(getPortfolioGrowthVaultKey(chainId, address))) ??
      []
    series.push({
      key: otherKey,
      label: 'Other vaults',
      color: OTHER_COLOR,
      partialAtClose: other.some(({ usd }) => usd === null) && other.some(({ usd }) => usd !== null)
    })
  }
  const balance: TLivePerformance['balance'] = []
  const data = dates.map<TStackedTimeline['data'][number]>(({ date, vaults: held }) => {
    const available = held.flatMap(({ usd }) => (usd === null ? [] : [usd]))
    const coverage: TBalanceCoverage =
      available.length === held.length ? 'complete' : available.length ? 'partial' : 'unavailable'
    const value = coverage === 'unavailable' ? null : available.reduce((sum, usd) => sum + usd, 0)
    balance.push({ date, value, coverage })

    const amounts = new Map(
      held.map(({ chainId, address, usd }) => [getPortfolioGrowthVaultKey(chainId, address), usd])
    )
    const vaultBalance = (key: string) => (amounts.has(key) ? amounts.get(key)! : 0)
    const otherAmounts = remainder.filter((key) => amounts.has(key)).map(vaultBalance)
    const otherValue =
      otherAmounts.length === 0 || otherAmounts.some((usd) => usd !== null)
        ? otherAmounts.reduce<number>((sum, usd) => sum + (usd ?? 0), 0)
        : null
    const row: TStackedTimeline['data'][number] = { date, stackBands: {} }
    series.reduce((total, { key }) => {
      const usd = key === otherKey ? otherValue : vaultBalance(key)
      row[key] = usd
      if (usd === null || value === null) return total
      row.stackBands[key] = [total, total + usd]
      return total + usd
    }, 0)
    return row
  })
  const maxBalance = Math.max(0, ...balance.map(({ value }) => value ?? 0))
  return { balance, breakdown: series.length ? { data, series, domain: [0, maxBalance] } : null }
}
