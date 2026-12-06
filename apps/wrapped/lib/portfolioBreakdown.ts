import { dollars } from '@wrapped/lib/highlights'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { isRelationshipVaultVisible } from '@wrapped/lib/vaultIdentity'
import type { TWrapped } from '@yearn/wrapped-contract'
import {
  buildPortfolioGrowthContributionChart,
  buildPortfolioGrowthVaultColorMap,
  CONTRIBUTION_COLORS,
  getPortfolioGrowthVaultKey,
  OTHER_COLOR,
  PORTFOLIO_GROWTH_MAX_VAULTS,
  type TPortfolioGrowthContributionFamily
} from '@yearn/wrapped-contract/growth-contributions'

const timestamp = (date: string) => Date.parse(date) / 1000
const STARTING_INDEX = 100

export function buildPortfolioBreakdown(payload: TWrapped, vaultData?: TStoryVaultData, isDemo = false) {
  const { baselineDate, isComplete, partial } = payload.return
  const points = partial?.points ?? payload.return.points
  if ((!isComplete && !partial) || !baselineDate || points.filter((point) => point.value !== null).length < 2)
    return null

  const hasVirtualBaseline = baselineDate < points[0]!.date
  const totalPoints = hasVirtualBaseline ? [{ date: baselineDate, value: STARTING_INDEX }, ...points] : points
  const names = new Map(
    vaultData?.identities.map((vault) => [getPortfolioGrowthVaultKey(vault.chainId, vault.address), vault.name])
  )
  const families = (vaultData?.performance.families ?? []).filter(isRelationshipVaultVisible)
  const familySeries: TPortfolioGrowthContributionFamily[] = families.flatMap((vault) => {
    const contributionByDate = new Map(vault.contributionPoints?.map((point) => [point.date, point.value]))
    if (contributionByDate.get(baselineDate) == null) return []
    return [
      {
        chainId: vault.chainId,
        vaultAddress: vault.address,
        label: names.get(getPortfolioGrowthVaultKey(vault.chainId, vault.address)) ?? vault.label,
        dataPoints: totalPoints.map(({ date }) => ({
          timestamp: timestamp(date),
          value: contributionByDate.get(date) ?? null
        }))
      }
    ]
  })
  if (isDemo) {
    const shares = [0.6, 0.28, 0.12]
    payload.vaults.forEach((vault, index) => {
      familySeries.push({
        chainId: vault.chainId,
        vaultAddress: vault.address,
        label: vault.label,
        dataPoints: totalPoints.map(({ date, value }) => ({
          timestamp: timestamp(date),
          value: value === null ? null : (value - STARTING_INDEX) * (shares[index] ?? 0)
        }))
      })
    })
  }
  if (!familySeries.some((family) => family.dataPoints.at(-1)?.value != null)) return null

  const chart = buildPortfolioGrowthContributionChart({
    totalPoints,
    familySeries,
    maxVaults: PORTFOLIO_GROWTH_MAX_VAULTS,
    baseContribution: { key: 'starting_index', label: 'Starting index', value: STARTING_INDEX }
  })
  const data = hasVirtualBaseline ? chart.data.slice(1) : chart.data
  const colors = buildPortfolioGrowthVaultColorMap(
    chart.series.flatMap(({ chainId, vaultAddress }) =>
      chainId !== null && vaultAddress !== null ? [{ chainId, vaultAddress }] : []
    )
  )
  const history = payload.highlights?.vaultResults?.earnings.history
  const close = history?.dates.lastIndexOf(data.at(-1)!.date) ?? -1
  const earnings = new Map(
    history?.vaults.map(({ chainId, address, values }) => [getPortfolioGrowthVaultKey(chainId, address), values[close]])
  )
  const namedKeys = new Set(colors.keys())
  const remainingVaults = payload.vaults.filter(
    ({ chainId, address }) => !namedKeys.has(getPortfolioGrowthVaultKey(chainId, address))
  )
  const otherValues = remainingVaults.flatMap(
    ({ chainId, address }) => earnings.get(getPortfolioGrowthVaultKey(chainId, address)) ?? []
  )
  const otherUsd = otherValues.length ? otherValues.reduce((sum, value) => sum + value, 0) : null
  const series = chart.series
    .filter((item) => !item.isBase && (!item.isOther || data.some((point) => point.other !== 0 && point.other != null)))
    .map((item) => ({
      ...item,
      earningsLabel:
        item.chainId !== null && item.vaultAddress !== null
          ? formatStackValue(earnings.get(getPortfolioGrowthVaultKey(item.chainId, item.vaultAddress)), 'usd')
          : formatStackValue(otherUsd, 'usd'),
      color:
        item.chainId !== null && item.vaultAddress !== null
          ? (colors.get(getPortfolioGrowthVaultKey(item.chainId, item.vaultAddress)) ?? CONTRIBUTION_COLORS[0])
          : OTHER_COLOR
    }))
  const domain: [number, number] = [
    Math.min(STARTING_INDEX, ...chart.bounds),
    Math.max(STARTING_INDEX, ...chart.bounds)
  ]
  return { data, series, domain }
}

export type TPortfolioBreakdown = NonNullable<ReturnType<typeof buildPortfolioBreakdown>>

type TStackPoint = {
  date: string
  stackBands: Record<string, [number, number] | null>
  [key: string]: TPortfolioBreakdown['data'][number][string]
}

export type TStackedTimeline = {
  data: TStackPoint[]
  series: Array<{ key: string; label: string; color: string; partialAtClose?: boolean; earningsLabel?: string }>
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

export function contributionArea(
  data: TStackPoint[],
  key: string,
  [min, max]: [number, number],
  showIsolated = false
): string {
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
    .filter((segment) => segment.length > (showIsolated ? 0 : 1))
    .map((segment) => {
      const top = segment.map(({ x, band }) => `${x},${y(band[1])}`)
      const bottom = segment.toReversed().map(({ x, band }) => `${x},${y(band[0])}`)
      return `M${top.join(' L')} L${bottom.join(' L')} Z`
    })
    .join(' ')
}
