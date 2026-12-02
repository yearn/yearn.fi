import { dollars } from '@wrapped/lib/highlights'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TBalanceCoverage, TWrapped } from '@yearn/wrapped-contract'
import {
  buildPortfolioGrowthContributionChart,
  buildPortfolioGrowthVaultColorMap,
  CONTRIBUTION_COLORS,
  getPortfolioGrowthVaultKey,
  OTHER_COLOR,
  PORTFOLIO_GROWTH_MAX_VAULTS
} from '@yearn/wrapped-contract/growth-contributions'

export function buildPortfolioBreakdown(payload: TWrapped, vaultData?: TStoryVaultData) {
  const results = payload.highlights?.vaultResults
  const history = results?.earnings.history
  if (!results || !history?.vaults.length) return null

  const names = new Map(
    payload.vaults.map((vault) => [getPortfolioGrowthVaultKey(vault.chainId, vault.address), vault.label])
  )
  vaultData?.identities.forEach((vault) => {
    names.set(getPortfolioGrowthVaultKey(vault.chainId, vault.address), vault.name)
  })
  const timestamps = history.dates.map((date) => Date.parse(date) / 1000)
  const totalPoints = history.dates.map((date, i) => {
    const known = history.vaults.flatMap(({ values }) => (values[i] == null ? [] : [values[i]]))
    const coverage: TBalanceCoverage = !known.length
      ? 'unavailable'
      : known.length === results.vaultCount
        ? 'complete'
        : 'partial'
    return { date, coverage, value: known.length ? known.reduce((sum, value) => sum + value, 0) : null }
  })
  const familySeries = history.vaults.map(({ chainId, address, values }) => ({
    chainId,
    vaultAddress: address,
    label: names.get(getPortfolioGrowthVaultKey(chainId, address)) ?? address,
    dataPoints: values.map((value, i) => ({ timestamp: timestamps[i]!, value }))
  }))
  const chart = buildPortfolioGrowthContributionChart({
    totalPoints,
    familySeries,
    maxVaults: PORTFOLIO_GROWTH_MAX_VAULTS
  })
  const { data } = chart
  const colors = buildPortfolioGrowthVaultColorMap(
    chart.series.flatMap(({ chainId, vaultAddress }) =>
      chainId !== null && vaultAddress !== null ? [{ chainId, vaultAddress }] : []
    )
  )
  const series = chart.series
    .filter((item) => !item.isBase && (!item.isOther || data.some((point) => point.other !== 0 && point.other != null)))
    .map((item) => ({
      ...item,
      color:
        item.chainId !== null && item.vaultAddress !== null
          ? (colors.get(getPortfolioGrowthVaultKey(item.chainId, item.vaultAddress)) ?? CONTRIBUTION_COLORS[0])
          : OTHER_COLOR
    }))
  const domain: [number, number] = [Math.min(0, ...chart.bounds), Math.max(0, ...chart.bounds)]
  return { data, series, domain, totalPoints }
}

export type TPortfolioBreakdown = NonNullable<ReturnType<typeof buildPortfolioBreakdown>>

type TStackPoint = {
  date: string
  stackBands: Record<string, [number, number] | null>
  [key: string]: TPortfolioBreakdown['data'][number][string]
}

export type TStackedTimeline = {
  data: TStackPoint[]
  series: Array<{ key: string; label: string; color: string; partialAtClose?: boolean }>
  domain: [number, number]
}

export function formatContribution(value: unknown): string {
  if (typeof value !== 'number') return 'Unavailable'
  const rounded = Number(value.toFixed(2))
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)} pp`
}

export function formatStackValue(value: unknown, unit: 'usd' | 'index', partial = false): string {
  if (unit === 'index') return formatContribution(value)
  return typeof value === 'number' ? `${dollars(value)}${partial ? ' (partial)' : ''}` : 'Unavailable'
}

export function contributionArea(data: TStackPoint[], key: string, [min, max]: [number, number]): string {
  const y = (value: number) => 150 - ((value - min) / (max - min || 1)) * 130
  const segments = data.reduce<Array<Array<{ x: number; band: [number, number] }>>>(
    (runs, point, index) => {
      const band = point.stackBands[key]
      if (band && point[key] != null) {
        runs.at(-1)!.push({ x: 15 + (index / Math.max(1, data.length - 1)) * 570, band })
      } else if (runs.at(-1)!.length) {
        runs.push([])
      }
      return runs
    },
    [[]]
  )
  return segments
    .filter((segment) => segment.length > 1)
    .map((segment) => {
      const top = segment.map(({ x, band }) => `${x},${y(band[1])}`)
      const bottom = segment.toReversed().map(({ x, band }) => `${x},${y(band[0])}`)
      return `M${top.join(' L')} L${bottom.join(' L')} Z`
    })
    .join(' ')
}
