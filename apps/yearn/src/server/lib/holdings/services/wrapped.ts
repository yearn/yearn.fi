import {
  buildLocalActivityHours,
  emptyActivityCounts,
  type TActivityCounts,
  type TWrapped,
  type TWrappedHighlights
} from '@yearn/wrapped-contract'
import { getSettledVaultBalances, summarizeSettledChainBalances } from '@/server/lib/holdings/services/aggregator'
import { getBundleGrowthIdentity, loadBundleGrowthContext } from '@/server/lib/holdings/services/bundleGrowthContext'
import {
  buildPositionTimelineIndex,
  generateDailyTimestampsFromRange,
  toSettledDayTimestamp
} from '@/server/lib/holdings/services/holdings'
import { projectBundleGrowthEvents } from '@/server/lib/holdings/services/pnlEvents'
import type { HoldingsPnLSimpleHistoryResponse } from '@/server/lib/holdings/services/pnlSimple'
import {
  getHoldingsProtocolReturnHistory,
  getHoldingsProtocolReturnPortfolio
} from '@/server/lib/holdings/services/pnlSimple'
import type { TRawPnlEvent } from '@/server/lib/holdings/services/pnlTypes'
import {
  getSettledAddressScopedContext,
  selectEvents,
  type TSettledAddressScopedContext
} from '@/server/lib/holdings/services/settledHoldingsContext'
import { getWrappedGovernance } from '@/server/lib/holdings/services/wrappedGovernance'
import { summarizeWrappedPositions } from '@/server/lib/holdings/services/wrappedPositions'
import { getWrappedVaultResults } from '@/server/lib/holdings/services/wrappedVaultResults'
import { SUPPORTED_CHAINS } from '@/server/lib/holdings/types'
import { getWrappedBalanceActivity } from './wrappedBalanceActivity'

const START = Date.UTC(2026, 0, 1) / 1000
const YEAR_END = Date.UTC(2027, 0, 1) / 1000 - 1
const date = (ts: number): string => new Date(ts * 1000).toISOString().slice(0, 10)

function activityType(event: TRawPnlEvent): keyof TActivityCounts {
  switch (event.kind) {
    case 'deposit':
      return event.isStakingVault ? 'stakes' : 'deposits'
    case 'withdrawal':
      return event.isStakingVault ? 'unstakes' : 'withdrawals'
    case 'transfer':
      return 'transfers'
  }
}

export function buildWrappedReturn(
  history: Pick<HoldingsPnLSimpleHistoryResponse, 'dataPoints'> & {
    summary: Pick<HoldingsPnLSimpleHistoryResponse['summary'], 'isComplete' | 'growthIsPartial'>
  },
  end: number,
  hasOpeningPosition = true
): TWrapped['return'] {
  const points = history.dataPoints.filter((point) => point.timestamp <= end)
  const baseline = points.findLast((point) => point.date === '2025-12-31')
  const yearPoints = points.filter((point) => point.timestamp >= START)
  // A wallet entering during the year has no exposed capital before its first index.
  // Use that first observation only if the pre-year index is null (no exposure).
  const base =
    baseline?.growthIndex != null
      ? baseline
      : !hasOpeningPosition && baseline?.growthIndex === null
        ? yearPoints.find((point) => point.growthIndex !== null)
        : undefined
  const last = yearPoints.at(-1)
  const hasSeries =
    baseline !== undefined &&
    yearPoints.length > 0 &&
    yearPoints.length === Math.floor((end - START + 1) / 86400) &&
    base?.growthIndex != null &&
    base.growthIndex > 0 &&
    last?.growthIndex != null &&
    yearPoints.filter((point) => point.timestamp >= base.timestamp).every((point) => point.growthIndex !== null)
  const indexIsPartial = history.summary.growthIsPartial?.index === true
  const complete = hasSeries && history.summary.isComplete && !indexIsPartial
  const indexPct = hasSeries ? (last.growthIndex! / base.growthIndex! - 1) * 100 : null
  const normalize = (includeValues: boolean) =>
    yearPoints.map((point) => ({
      date: point.date,
      value: includeValues && point.growthIndex !== null ? (point.growthIndex / base!.growthIndex!) * 100 : null
    }))
  return {
    pct: complete ? indexPct : null,
    baselineDate: base?.date ?? null,
    isComplete: Boolean(complete),
    points: normalize(complete),
    ...(indexIsPartial && indexPct !== null ? { partial: { pct: indexPct, points: normalize(true) } } : {})
  }
}

export async function getWrapped(
  address: string,
  clock?: Intl.DateTimeFormat,
  includeHighlights = false
): Promise<TWrapped> {
  const contextRequest = getSettledAddressScopedContext({ userAddress: address })
  // The existing engine shares the context request and its event/PPS/price caches.
  const [context, history] = await Promise.all([
    contextRequest,
    getHoldingsProtocolReturnHistory(address, 'all', undefined, contextRequest)
  ])
  return buildWrapped(address, context, history, clock, includeHighlights)
}

export async function getWrappedBundle(addresses: string[], clock?: Intl.DateTimeFormat) {
  const first = addresses[0]!
  const isMultiWallet = addresses.length > 1
  const address = isMultiWallet ? getBundleGrowthIdentity(addresses) : first
  const members = isMultiWallet ? new Set(addresses) : undefined
  const contextRequest = isMultiWallet
    ? loadBundleGrowthContext(addresses, address)
    : getSettledAddressScopedContext({ userAddress: first })
  const [context, { protocolReturn: history }] = await Promise.all([
    contextRequest,
    getHoldingsProtocolReturnPortfolio(address, 'all', undefined, contextRequest, members)
  ])
  const payload = await buildWrapped(address, context, history, clock, true, addresses)
  const withinRecap = ({ timestamp }: { timestamp: number }) =>
    timestamp >= START - 86400 && timestamp <= Math.min(context.maxTimestamp, YEAR_END)
  return {
    payload,
    history: {
      ...history,
      dataPoints: history.dataPoints.filter(withinRecap),
      familySeries: history.familySeries.map((family) => ({
        ...family,
        dataPoints: family.dataPoints.filter(withinRecap)
      }))
    }
  }
}

async function buildWrapped(
  address: string,
  context: TSettledAddressScopedContext,
  history: HoldingsPnLSimpleHistoryResponse,
  clock: Intl.DateTimeFormat | undefined,
  includeHighlights: boolean,
  addresses?: string[]
): Promise<TWrapped> {
  const end = Math.min(context.maxTimestamp, YEAR_END)
  if (end < START) throw new Error('The recap year has no settled days')
  const events = selectEvents(context).events.filter((event) => event.blockTimestamp <= end)
  const visible =
    addresses && addresses.length > 1 ? projectBundleGrowthEvents(events, new Set(addresses), address) : events
  const timeline = context.timeline.filter(
    (event) => !context.vaultMetadata.get(`${event.chainId}:${event.vaultAddress}`)?.isHidden
  )
  const index = buildPositionTimelineIndex(timeline)
  const vaults = summarizeWrappedPositions(index, context.vaultMetadata, START, end)
  const eventsInYear = visible.filter((event) => event.blockTimestamp >= START)
  const periodEvents = eventsInYear.map((event) => ({ timestamp: event.blockTimestamp, type: activityType(event) }))
  const monthly = Array.from({ length: new Date(end * 1000).getUTCMonth() + 1 }, (_, month) => ({
    month: `2026-${String(month + 1).padStart(2, '0')}`,
    count: 0,
    byType: emptyActivityCounts()
  }))
  const hours = Array.from({ length: 24 }, () => 0)
  const flowRequest = includeHighlights
    ? getWrappedBalanceActivity(
        events.filter((e) => e.blockTimestamp >= START),
        addresses ?? [address.toLowerCase()],
        context.vaultMetadata
      ).catch(() => undefined)
    : undefined
  periodEvents.forEach(({ timestamp, type }) => {
    const instant = new Date(timestamp * 1000)
    const month = monthly[instant.getUTCMonth()]!
    month.count += 1
    month.byType[type] += 1
    hours[instant.getUTCHours()]! += 1
  })
  const hasOpeningPosition = Array.from(index.values()).some((entry) => {
    const before = entry.timestamps.findLastIndex((ts) => ts < START)
    return before >= 0 && entry.balances[before]! > 0n
  })
  const returns = buildWrappedReturn(history, end, hasOpeningPosition)
  const usedChains = new Set(vaults.map((vault) => vault.chainId))
  const governanceRequest = includeHighlights
    ? getWrappedGovernance(addresses ?? [address], START, end).catch(() => null)
    : undefined
  const highlights = async (): Promise<TWrappedHighlights> => {
    const deposits = new Map<string, NonNullable<TWrappedHighlights['goTo']>>()
    eventsInYear.forEach((event) => {
      if (event.kind !== 'deposit' || event.isStakingVault) return
      const address = event.familyVaultAddress.toLowerCase()
      const key = `${event.chainId}:${address}`
      const vault = deposits.get(key)
      if (vault) vault.deposits += 1
      else
        deposits.set(key, {
          chainId: event.chainId,
          address,
          label: context.vaultMetadata.get(key)?.token.symbol ?? `${address.slice(0, 6)}…${address.slice(-4)}`,
          deposits: 1
        })
    })
    const ranking = Array.from(deposits.values()).sort(
      (a, b) => b.deposits - a.deposits || a.chainId - b.chainId || a.address.localeCompare(b.address)
    )
    const chainIds = [...new Set(ranking.map((vault) => vault.chainId))].sort((a, b) => a - b)
    const depositChains = chainIds.map((id) => ({
      id,
      name: SUPPORTED_CHAINS.find((chain) => chain.id === id)?.name ?? `Chain ${id}`
    }))
    const timestamps = generateDailyTimestampsFromRange(START, end).map((ts) =>
      Math.min(end, toSettledDayTimestamp(ts))
    )
    const [vaultBalances, vaultResults] = await Promise.all([
      getSettledVaultBalances(context, index, timestamps).catch(() => undefined),
      getWrappedVaultResults({
        context,
        index,
        vaults,
        timestamps,
        start: START,
        end,
        events: events.filter((event) => event.blockTimestamp >= START),
        bundleMembers: addresses && addresses.length > 1 ? new Set(addresses) : undefined
      }).catch(() => undefined)
    ])
    const snapshotsByDate = new Map(vaultBalances?.map((snapshot) => [snapshot.date, snapshot]))
    const monthEnds = monthly.map((_, month) => date(Math.min(end, Date.UTC(2026, month + 1, 1) / 1000 - 1)))
    const chainBalances = chainIds.length
      ? monthEnds.map((date) => {
          const day = snapshotsByDate.get(date)
          return {
            date,
            values: day
              ? summarizeSettledChainBalances(day.vaults, chainIds)
              : chainIds.map((chainId) => ({ chainId, usd: null }))
          }
        })
      : []
    return { depositChains, chainBalances, vaultBalances, vaultResults, goTo: ranking[0] ?? null }
  }
  const [vaultHighlights, governance, portfolioFlowDays] = await Promise.all([
    includeHighlights ? highlights() : undefined,
    governanceRequest,
    flowRequest
  ])
  const recapHighlights = vaultHighlights ? { ...vaultHighlights, governance: governance ?? undefined } : undefined
  const issues = [
    ...(includeHighlights && !portfolioFlowDays
      ? ['Transaction classifications for the balance chart are unavailable.']
      : []),
    ...(governance === null ? ['Governance position history is unavailable.'] : []),
    ...(returns.partial
      ? ['Calendar-year return is partial because some vaults lack historical valuation data.']
      : !returns.isComplete
        ? ['Calendar-year return is unavailable because index coverage is incomplete.']
        : []),
    ...(context.metadataFetchFailedVaults > 0 ? ['Some vault metadata is unavailable.'] : []),
    ...(vaults.some((vault) => !vault.isComplete) ? ['Some share histories are incomplete.'] : [])
  ]
  return {
    version: 2,
    address: address.toLowerCase(),
    ...(addresses ? { addresses } : {}),
    generatedAt: new Date().toISOString(),
    source: 'yearn-holdings',
    period: { year: 2026, start: date(START), end: date(end), partial: end < YEAR_END },
    coverage: {
      isComplete: issues.length === 0,
      issues,
      chains: SUPPORTED_CHAINS.filter((chain) => usedChains.has(chain.id)).map(({ id, name }) => ({ id, name }))
    },
    firstActivity: visible.reduce<number | null>(
      (first, event) => (first === null ? event.blockTimestamp : Math.min(first, event.blockTimestamp)),
      null
    ),
    return: returns,
    vaults,
    ...(recapHighlights ? { highlights: recapHighlights } : {}),
    activity: {
      deposits: monthly.reduce((sum, month) => sum + month.byType.deposits, 0),
      withdrawals: monthly.reduce((sum, month) => sum + month.byType.withdrawals, 0),
      transfers: monthly.reduce((sum, month) => sum + month.byType.transfers, 0),
      portfolioFlowDays,
      monthly,
      hours,
      ...(clock ? { localHours: buildLocalActivityHours(periodEvents, clock) } : {})
    }
  }
}
