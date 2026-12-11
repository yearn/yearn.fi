import { usePlausible } from '@hooks/usePlausible'
import { EmptySectionCard } from '@pages/portfolio/components/EmptySectionCard'
import { PortfolioDropdown } from '@pages/portfolio/components/PortfolioDropdown'
import { PortfolioHeaderSection } from '@pages/portfolio/components/PortfolioHeaderSection'
import { PortfolioHistoryBreakdownModal } from '@pages/portfolio/components/PortfolioHistoryBreakdownModal'
import {
  EMBEDDED_PORTFOLIO_CHART_CLASS_NAME,
  PORTFOLIO_CHART_MARGIN,
  PORTFOLIO_CHART_NOTICE_CLASS_NAME,
  PortfolioHistoryChart,
  PortfolioHistoryChartControls,
  type TGrowthDisplayMode,
  type TPortfolioHistoryChartTab,
  type TPortfolioHistoryChartTimeframe
} from '@pages/portfolio/components/PortfolioHistoryChart'
import { PortfolioOverview } from '@pages/portfolio/components/PortfolioOverview'
import { PortfolioWalletLabel } from '@pages/portfolio/components/PortfolioWalletLabel'
import { SavedWalletOtherPositions } from '@pages/portfolio/components/SavedWalletOtherPositions'
import {
  comparePortfolioGrowthVaults,
  getPortfolioGrowthVaultKey,
  mapPortfolioGrowthVaults,
  type TMappedPortfolioGrowthVault,
  toPortfolioGrowthDisplay
} from '@pages/portfolio/hooks/usePortfolioGrowth'
import { usePortfolioHistoryLoadTracking } from '@pages/portfolio/hooks/usePortfolioHistoryLoadTracking'
import {
  buildPortfolioVaultLookup,
  getLatestYvUsdHistoricalApyValue,
  getPortfolioApyMetrics,
  getPortfolioVaultEstimatedAPY,
  getPortfolioVaultFlags
} from '@pages/portfolio/hooks/usePortfolioModel.helpers'
import {
  usePortfolioSettledDay,
  useSavedWalletGrowth,
  useSavedWalletPortfolio
} from '@pages/portfolio/hooks/useSavedWalletPortfolio'
import type { TPortfolioHistoryDenomination, TPortfolioHistoryTimeframe } from '@pages/portfolio/types/api'
import {
  getSavedPortfolioVaultRows,
  type TSavedWalletPosition,
  type TSavedWalletVaultRow
} from '@pages/portfolio/utils/savedPortfolioVaultRows'
import {
  combineWalletHistory,
  combineWalletPositions,
  type TChartBreakdownPoint
} from '@pages/portfolio/utils/savedWalletPortfolio'
import { ChartContainer, ChartTooltip } from '@pages/vaults/components/detail/charts/ChartPrimitives'
import {
  CHART_Y_AXIS_TICK_MARGIN,
  CHART_Y_AXIS_TICK_STYLE,
  CHART_Y_AXIS_WIDTH
} from '@pages/vaults/components/detail/charts/chartLayout'
import { VaultsListHead } from '@pages/vaults/components/list/VaultsListHead'
import { formatSignedPortfolioGrowthUsd, VaultsListRowPresentation } from '@pages/vaults/components/list/VaultsListRow'
import { useAppSettings } from '@pages/vaults/contexts/useAppSettings'
import { getVaultTVL } from '@pages/vaults/domain/kongVaultSelectors'
import { useYvUsdCharts } from '@pages/vaults/hooks/useYvUsdCharts'
import { useYvUsdVaults } from '@pages/vaults/hooks/useYvUsdVaults'
import { usePersistedShowHiddenVaults } from '@pages/vaults/hooks/vaultsFiltersStorage'
import {
  formatChartMonthYearLabel,
  formatChartTooltipDate,
  getChartMonthlyTicks,
  getTimeframeLimit
} from '@pages/vaults/utils/charts'
import { getWeightedYvUsdApy } from '@pages/vaults/utils/yvUsd'
import { EmptyState } from '@shared/components/EmptyState'
import { YearnLogoSpinner } from '@shared/components/YearnLogoSpinner'
import { useYearn } from '@shared/contexts/useYearn'
import type { TSortDirection } from '@shared/types'
import { formatAmount, formatTvlDisplay, formatUSD, numberSort, truncateHex } from '@shared/utils'
import { PLAUSIBLE_EVENTS } from '@shared/utils/plausible'
import { calculateVaultEstimatedAPY, calculateVaultHistoricalAPY } from '@shared/utils/vaultApy'
import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts'
import { type Address, formatUnits } from 'viem'
import { canonicalChains } from '@/config/chainDefinitions'

const chartConfig = {
  value: { color: 'var(--chart-1)' }
}

function displayValue(value: number | null) {
  return value === null ? 'Unavailable' : formatUSD(value)
}

function SavedWalletHistoryChart({
  data,
  denomination,
  onDateSelect
}: {
  data: ReturnType<typeof combineWalletHistory>
  denomination: TPortfolioHistoryDenomination
  onDateSelect: (date: string, value: number) => void
}) {
  const gradientId = useId()
  return (
    <div className="min-h-0 flex-1">
      <ChartContainer
        config={chartConfig}
        style={{ height: '100%', aspectRatio: 'unset' }}
        aria-label={`Settled wallet balance history in ${denomination.toUpperCase()}`}
        className="cursor-pointer"
      >
        <ComposedChart
          data={data}
          margin={PORTFOLIO_CHART_MARGIN}
          accessibilityLayer
          onClick={({ activeLabel }) => {
            const point = data.find(({ date }) => date === activeLabel)
            if (point && point.value !== null) onDateSelect(point.date, point.value)
          }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.5} />
              <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            ticks={getChartMonthlyTicks(data)}
            tickFormatter={formatChartMonthYearLabel}
            tick={{ fill: 'var(--chart-axis)' }}
            axisLine={{ stroke: 'var(--chart-axis)' }}
            tickLine={{ stroke: 'var(--chart-axis)' }}
          />
          <YAxis
            domain={[0, 'auto']}
            tickFormatter={(value: number) =>
              value
                ? denomination === 'eth'
                  ? formatAmount(value, 0, 2)
                  : formatTvlDisplay(value, {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0
                    })
                : ''
            }
            mirror
            width={CHART_Y_AXIS_WIDTH}
            tickMargin={CHART_Y_AXIS_TICK_MARGIN}
            tick={CHART_Y_AXIS_TICK_STYLE}
            axisLine={{ stroke: 'var(--chart-axis)' }}
            tickLine={{ stroke: 'var(--chart-axis)' }}
          />
          <ChartTooltip
            filterNull={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as (typeof data)[number] | undefined
              if (!active || !point) return null
              return (
                <div className="rounded-md border border-border bg-surface p-2">
                  <div>{formatChartTooltipDate(point.date)} UTC</div>
                  <div className="font-semibold">
                    {denomination === 'eth' && point.value !== null
                      ? `${formatAmount(point.value, 2, 4)} ETH`
                      : displayValue(point.value)}
                  </div>
                  {point.value !== null ? (
                    <div className="text-xs text-text-secondary">Click to see breakdown</div>
                  ) : null}
                </div>
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="value"
            fill={`url(#${gradientId})`}
            fillOpacity={1}
            stroke="none"
            isAnimationActive={false}
            tooltipType="none"
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--color-value)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: 'var(--color-value)' }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
    </div>
  )
}

function WalletBreakdown({ position }: { position: TSavedWalletPosition }) {
  return (
    <div className="space-y-2 border-border border-t bg-surface-secondary/40 px-4 py-3 text-sm md:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3 className="font-semibold">Wallet breakdown</h3>
        {position.shares !== undefined && position.decimals !== undefined ? (
          <p className="break-all text-text-secondary">{formatUnits(position.shares, position.decimals)} shares</p>
        ) : null}
      </div>
      <ul className="divide-y divide-border">
        {position.wallets.map(({ address, value }) => (
          <li key={address} className="flex justify-between gap-2 py-1">
            <span className="font-mono" title={address}>
              {truncateHex(address, 6)}
            </span>
            <span>{displayValue(value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function UncataloguedVaultRow({
  position,
  growth
}: {
  position: TSavedWalletPosition
  growth?: TMappedPortfolioGrowthVault
}) {
  const { chainId, vaultAddress, value } = position
  const chain = canonicalChains.find(({ id }) => id === chainId)?.name ?? `Chain ${chainId}`
  return (
    <details className="bg-surface">
      <summary className="relative cursor-pointer list-none px-4 py-4 md:grid md:grid-cols-24 md:items-center md:px-6 md:pr-20">
        <span className="flex min-w-0 flex-col md:col-span-9">
          <Link className="font-black text-lg hover:underline" href={`/vaults/${chainId}/${vaultAddress}`}>
            {position.symbol || truncateHex(vaultAddress, 6)}
          </Link>
          <span className="text-xs text-text-secondary">{chain}</span>
        </span>
        <span className="hidden justify-end text-text-secondary md:col-span-3 md:flex">—</span>
        <span className="hidden justify-end text-text-secondary md:col-span-3 md:flex">—</span>
        <span className="flex justify-end md:col-span-3">
          {growth?.growthUsd != null ? formatSignedPortfolioGrowthUsd(growth.growthUsd, growth.status !== 'ok') : '—'}
        </span>
        <span className="mt-2 flex gap-2 border-border border-t pt-2 md:col-span-3 md:mt-0 md:justify-end md:border-0 md:pt-0">
          <span className="text-sm text-text-secondary md:hidden">Holdings</span>
          <span className="font-semibold">{displayValue(value)}</span>
        </span>
        <span className="absolute top-4 right-5 text-text-secondary" aria-hidden="true">
          ⌄
        </span>
      </summary>
      <WalletBreakdown position={position} />
    </details>
  )
}

const vaultViewOptions = ['Bundle', 'Wallet'] as const
type TVaultView = (typeof vaultViewOptions)[number]

function getEmptyPositionsMessage(isLoading: boolean, isComplete: boolean) {
  if (isLoading) return 'Searching for Yearn balances…'
  return isComplete ? 'No open indexed Yearn positions' : 'Positions are unavailable'
}

function SavedWalletVaultRows({
  rows,
  wallets,
  growthByVault,
  isGrowthLoading,
  sortBy = 'holdings',
  sortDirection
}: {
  rows: TSavedWalletVaultRow[]
  wallets: readonly Address[]
  growthByVault: ReadonlyMap<string, TMappedPortfolioGrowthVault>
  isGrowthLoading: boolean
  sortBy?: string
  sortDirection: TSortDirection
}) {
  function getSortValue({ vault, yvUsdPositionApy }: TSavedWalletVaultRow): number | undefined {
    if (!vault) return
    if (sortBy === 'tvl') return getVaultTVL(vault).tvl ?? undefined
    return (yvUsdPositionApy ? yvUsdPositionApy.blendedApy : getPortfolioVaultEstimatedAPY(vault)) ?? undefined
  }

  const sorted =
    sortBy === 'holdings' && sortDirection !== 'asc'
      ? rows
      : rows.toSorted((left, right) => {
          if (sortBy === 'growth') {
            return comparePortfolioGrowthVaults(
              growthByVault.get(getPortfolioGrowthVaultKey(left.position)),
              growthByVault.get(getPortfolioGrowthVaultKey(right.position)),
              sortDirection
            )
          }
          if (sortBy === 'tvl' || sortBy === 'apy') {
            return numberSort({ a: getSortValue(left), b: getSortValue(right), sortDirection })
          }
          return (left.position.value ?? Number.POSITIVE_INFINITY) - (right.position.value ?? Number.POSITIVE_INFINITY)
        })

  return (
    <>
      {sorted.map(({ position, vault, yvUsdPositionApy }) => {
        const key = `${position.chainId}:${position.vaultAddress}`
        const growth = growthByVault.get(getPortfolioGrowthVaultKey(position))
        if (!vault) return <UncataloguedVaultRow key={key} position={position} growth={growth} />
        return (
          <VaultsListRowPresentation
            key={key}
            currentVault={vault}
            yvUsdPositionApy={yvUsdPositionApy}
            flags={getPortfolioVaultFlags(vault)}
            hasWalletAddress
            holdingsValue={position.value}
            holdingsBreakdown={<WalletBreakdown position={position} />}
            portfolioWallets={wallets}
            isPortfolioGrowthLoading={isGrowthLoading}
            portfolioGrowth={toPortfolioGrowthDisplay(growth)}
            showBoostDetails={false}
            activeProductType="all"
            showStrategies
            showAllocatorChip={false}
            showProductTypeChipOverride
            showHoldingsChipOverride={false}
            mobileSecondaryMetric="holdings"
            expandedChartVariant="portfolio-user-tvl-overlay"
            clickEventName={PLAUSIBLE_EVENTS.VAULT_CLICK_PORTFOLIO_LIST_ROW}
          />
        )
      })}
    </>
  )
}

function WalletVaultGroup({
  wallet,
  rows,
  emptyMessage,
  date,
  timeframe,
  sortDirection
}: {
  wallet: Address
  rows: TSavedWalletVaultRow[]
  emptyMessage: string
  date: string
  timeframe: TPortfolioHistoryTimeframe
  sortDirection: TSortDirection
}) {
  const headingId = useId()
  const groupRef = useRef<HTMLElement>(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const element = groupRef.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    // Observe the real group so only on-screen rows ask for their wallet growth.
    const observer = new IntersectionObserver(([entry]) => setIsVisible(Boolean(entry?.isIntersecting)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const shouldLoadGrowth = isVisible && rows.length > 0
  // Leave the query when scrolled away so React Query can abort queued work.
  const growth = useSavedWalletGrowth(shouldLoadGrowth ? [wallet] : [], date, timeframe)

  return (
    <section ref={groupRef} aria-labelledby={headingId} className="bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b bg-surface-secondary px-4 py-2.5 md:px-6">
        <h3 id={headingId} className="min-w-0 font-semibold text-sm">
          <PortfolioWalletLabel wallet={wallet} className="wrap-anywhere" />
        </h3>
        {growth.isError ? (
          <button type="button" className="text-sm underline" onClick={() => void growth.refetch()}>
            Retry growth
          </button>
        ) : null}
      </div>
      {rows.length ? (
        <div className="flex flex-col gap-px bg-border">
          <SavedWalletVaultRows
            rows={rows}
            wallets={[wallet]}
            growthByVault={mapPortfolioGrowthVaults(growth.data?.growth.vaults ?? [])}
            isGrowthLoading={shouldLoadGrowth && growth.isPending}
            sortDirection={sortDirection}
          />
        </div>
      ) : (
        <p className="px-4 py-3 text-sm text-text-secondary md:px-6">{emptyMessage}</p>
      )}
    </section>
  )
}

export function SavedWalletPortfolio({
  wallets,
  isConnectedView = false,
  isBundle = false
}: {
  wallets: Address[]
  isConnectedView?: boolean
  isBundle?: boolean
}) {
  const trackEvent = usePlausible()
  const { allVaults } = useYearn()
  const { listVault: yvUsdVault, unlockedVault, lockedVault } = useYvUsdVaults()
  const { apyData: yvUsdHistoricalApyData } = useYvUsdCharts()
  const { shouldHideDust } = useAppSettings()
  const showHiddenVaults = usePersistedShowHiddenVaults()
  const vaultLookup = useMemo(() => buildPortfolioVaultLookup(allVaults), [allVaults])
  const [denomination, setDenomination] = useState<TPortfolioHistoryDenomination>('usd')
  const [timeframe, setTimeframe] = useState<TPortfolioHistoryChartTimeframe>('1y')
  const [tab, setTab] = useState<TPortfolioHistoryChartTab>('balance')
  const [mode, setMode] = useState<TGrowthDisplayMode | null>(null)
  const [viewBy, setViewBy] = useState<TVaultView>('Bundle')
  const [sortBy, setSortBy] = useState('holdings')
  const [sortDirection, setSortDirection] = useState<TSortDirection>('desc')
  const [breakdownPoint, setBreakdownPoint] = useState<TChartBreakdownPoint | null>(null)
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(false)
  const showWalletGroups = wallets.length > 1 && viewBy === 'Wallet'
  const settledDay = usePortfolioSettledDay()
  const settledDate = settledDay.data
  const fetchTimeframe = timeframe === 'all' ? 'all' : '1y'
  const { positions, history, growth } = useSavedWalletPortfolio(
    wallets,
    settledDate,
    denomination,
    fetchTimeframe,
    showHiddenVaults
  )
  const combined = combineWalletPositions(
    positions.map(({ data }) => data),
    settledDate ?? ''
  )
  const chart = combineWalletHistory(
    history.map(({ data }) => data),
    settledDate ?? ''
  ).slice(-getTimeframeLimit(timeframe))
  const protocolReturn = growth.data?.protocolReturn
  const annualized = protocolReturn?.dataPoints.at(-1)?.annualizedProtocolReturnPct
  const growthByVault = mapPortfolioGrowthVaults(growth.data?.growth.vaults ?? [])
  const loadingPositions = positions.some(({ isPending }) => isPending)
  const loadingHistory = history.some(({ isPending }) => isPending)
  const failedHistory = history.filter(({ isError }) => isError)
  const reserveNoticeSpace =
    failedHistory.length > 0 || Object.values(protocolReturn?.summary.growthIsPartial ?? {}).some(Boolean)
  const hasHistory = chart.some(({ value }) => value !== null)
  const historyLoadKey = isConnectedView && settledDate ? `${wallets[0]}:${settledDate}:${fetchTimeframe}` : null
  const balanceError = failedHistory[0]?.error
  usePortfolioHistoryLoadTracking({
    eventName: PLAUSIBLE_EVENTS.PORTFOLIO_BALANCE_HISTORY_LOAD,
    loadKey: historyLoadKey ? `${historyLoadKey}:${denomination}` : null,
    timeframe: fetchTimeframe,
    denomination,
    isLoading: loadingHistory,
    isEmpty: !hasHistory && !balanceError,
    error: balanceError,
    pointCount: history[0]?.data?.dataPoints.length
  })
  usePortfolioHistoryLoadTracking({
    eventName: PLAUSIBLE_EVENTS.PORTFOLIO_PROTOCOL_RETURN_HISTORY_LOAD,
    loadKey: historyLoadKey,
    timeframe: fetchTimeframe,
    denomination,
    isLoading: growth.isPending,
    isEmpty: protocolReturn?.dataPoints.length === 0,
    error: growth.error,
    pointCount: protocolReturn?.dataPoints.length
  })
  const retryPositions = positions.filter(
    (query) =>
      !query.isPending &&
      (query.isError ||
        query.data?.summary.hasIncompleteShares ||
        query.data?.hiddenVaults?.some((vault) => vault.status !== 'ok') ||
        query.data?.vaults.some((vault) => vault.status !== 'ok'))
  )
  const vaultRowOptions = {
    vaultLookup,
    yvUsdVault,
    yvUsdCurrentApys: {
      unlocked: calculateVaultEstimatedAPY(unlockedVault) || null,
      locked: calculateVaultEstimatedAPY(lockedVault) || null
    },
    yvUsdHistoricalApys: {
      unlocked: getLatestYvUsdHistoricalApyValue(yvUsdHistoricalApyData, 'unlocked'),
      locked: getLatestYvUsdHistoricalApyValue(yvUsdHistoricalApyData, 'locked')
    },
    showHiddenVaults,
    shouldHideDust
  }
  const rows = getSavedPortfolioVaultRows({ positions: combined.rows, ...vaultRowOptions })
  const historicalTotals = rows.reduce(
    (totals, { position: { value }, vault, yvUsdPositionApy, yvUsdHistoricalApy }) => {
      if (value === null || value <= 0) return totals
      const historical = yvUsdPositionApy
        ? (yvUsdHistoricalApy ?? null)
        : vault
          ? calculateVaultHistoricalAPY(vault)
          : null
      return {
        value: totals.value + value,
        historical: totals.historical !== null && historical !== null ? totals.historical + historical * value : null
      }
    },
    { value: 0, historical: 0 } as { value: number; historical: number | null }
  )
  const completeValue =
    combined.fullyValuedWallets === wallets.length &&
    rows.every(({ position }) => position.wallets.every(({ value }) => value !== null))
      ? historicalTotals.value
      : 0
  const currentApy = getPortfolioApyMetrics(
    completeValue
      ? rows.map(({ position: { value }, vault, yvUsdPositionApy }) => {
          if (yvUsdPositionApy) {
            const { locked, unlocked } = yvUsdPositionApy
            const apy = getWeightedYvUsdApy({
              lockedValue: locked.value,
              lockedApy: locked.apy,
              unlockedValue: unlocked.value,
              unlockedApy: unlocked.apy
            })
            return { value, apy }
          }
          return { value, apy: vault ? getPortfolioVaultEstimatedAPY(vault) : null }
        })
      : []
  )

  function sortPositions(field: string, direction: TSortDirection): void {
    setSortBy(field)
    setSortDirection(direction)
  }

  function openBreakdown(date: string, value: number): void {
    trackEvent(PLAUSIBLE_EVENTS.PORTFOLIO_HISTORY_BREAKDOWN_CLICK, {
      props: { denomination, timeframe }
    })
    setBreakdownPoint({
      date,
      value,
      denomination,
      wallets: wallets.map((address, index) => {
        const point = history[index]?.data?.dataPoints.find((point) => point.date === date)
        return { address, value: point?.value ?? null, coverage: point?.coverage ?? 'unavailable' }
      })
    })
    setIsBreakdownOpen(true)
  }

  if (!settledDate && settledDay.isError) {
    return (
      <EmptyState
        title="Unable to load the settled portfolio date"
        action={
          <button type="button" className="underline" onClick={() => void settledDay.refetch()}>
            Retry portfolio
          </button>
        }
      />
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PortfolioOverview
        allowOverflow={tab === 'growth'}
        chart={
          <PortfolioHistoryChartControls
            activeTab={tab}
            onActiveTabChange={setTab}
            denomination={denomination}
            onDenominationChange={setDenomination}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            resolvedGrowthDisplayMode={mode ?? protocolReturn?.summary.recommendedGrowthDisplay ?? 'index'}
            onGrowthDisplayModeOverrideChange={setMode}
            className="h-[380px]"
          >
            {tab === 'balance' ? (
              <section className={EMBEDDED_PORTFOLIO_CHART_CLASS_NAME} aria-label="Balance history">
                {reserveNoticeSpace ? (
                  <div className={PORTFOLIO_CHART_NOTICE_CLASS_NAME}>
                    {!loadingHistory && failedHistory.length > 0 ? (
                      <button
                        type="button"
                        className="underline"
                        onClick={() => failedHistory.forEach(({ refetch }) => void refetch())}
                      >
                        Retry history
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {!loadingHistory && hasHistory ? (
                  <SavedWalletHistoryChart data={chart} denomination={denomination} onDateSelect={openBreakdown} />
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-sm text-text-secondary">
                    {loadingHistory ? <YearnLogoSpinner className="size-10" logoClassName="size-6" /> : null}
                    {loadingHistory ? 'Loading balance history…' : 'Balance history is unavailable.'}
                  </div>
                )}
              </section>
            ) : (
              <PortfolioHistoryChart
                balanceData={null}
                balanceIsLoading={false}
                protocolReturnData={protocolReturn?.dataPoints ?? null}
                protocolReturnSummary={protocolReturn?.summary ?? null}
                protocolReturnFamilySeries={protocolReturn?.familySeries ?? []}
                protocolReturnIsLoading={growth.isPending}
                protocolReturnIsEmpty={protocolReturn?.dataPoints.length === 0}
                protocolReturnError={growth.error}
                denomination={denomination}
                timeframe={timeframe}
                activeTab={tab}
                growthDisplayModeOverride={mode}
                onGrowthDisplayModeOverrideChange={setMode}
                embedded
                reserveNoticeSpace={reserveNoticeSpace}
              />
            )}
          </PortfolioHistoryChartControls>
        }
        metrics={
          <PortfolioHeaderSection
            totalPortfolioValue={combined.value}
            balanceNote={
              retryPositions.length || growth.isError ? (
                <div className="mt-1 space-y-0.5 text-xs text-text-secondary">
                  {retryPositions.length ? (
                    <button
                      type="button"
                      className="underline"
                      onClick={() => retryPositions.forEach(({ refetch }) => void refetch())}
                    >
                      Retry positions
                    </button>
                  ) : null}
                  {growth.isError ? (
                    <button type="button" className="block underline" onClick={() => void growth.refetch()}>
                      Retry growth
                    </button>
                  ) : null}
                </div>
              ) : undefined
            }
            blendedMetrics={{
              blendedCurrentAPY: currentApy.blendedAPY,
              blendedHistoricalAPY:
                completeValue && historicalTotals.historical !== null
                  ? (historicalTotals.historical / completeValue) * 100
                  : null,
              estimatedAnnualReturn: currentApy.estimatedAnnualReturn
            }}
            hasKatanaHoldings={combined.rows.some(({ chainId }) => chainId === 747474)}
            isHoldingsLoading={loadingPositions && combined.value === null}
            isSearchingBalances={false}
            isProtocolReturnLoading={growth.isPending}
            annualizedProtocolReturnPct={annualized}
            annualizedIsPartial={Boolean(protocolReturn?.summary.growthIsPartial?.usd)}
          />
        }
      />
      <section className="flex flex-col gap-2" aria-label="Vault positions">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-lg text-text-primary">Vaults</h2>
          {wallets.length > 1 ? (
            <PortfolioDropdown
              label={`View by: ${viewBy}`}
              value={viewBy}
              onChange={setViewBy}
              groups={[{ options: vaultViewOptions.map((option) => ({ value: option, label: option })) }]}
            />
          ) : null}
        </div>
        {showWalletGroups || rows.length ? (
          <div className="rounded-lg">
            <VaultsListHead
              sortBy={sortBy}
              sortDirection={sortDirection}
              onSort={sortPositions}
              wrapperClassName="rounded-t-lg border border-border bg-surface-secondary"
              containerClassName="rounded-t-lg bg-surface-secondary"
              leftColumnClassName="col-span-9"
              rightColumnClassName="col-span-15"
              items={[
                { label: 'Vault Name', value: 'vault', sortable: false, className: 'col-span-12' },
                { label: 'Est. APY', value: 'apy', sortable: isConnectedView, className: 'col-span-3' },
                { label: 'TVL', value: 'tvl', sortable: isConnectedView, className: 'col-span-3' },
                { label: 'Growth', value: 'growth', sortable: isConnectedView, className: 'col-span-3' },
                { label: 'Holdings', value: 'holdings', className: 'col-span-3 justify-end' }
              ]}
            />
            <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-border md:rounded-t-none md:border-t-0">
              {showWalletGroups ? (
                wallets.map((wallet, index) => {
                  const query = positions[index]
                  const group = combineWalletPositions([query?.data], settledDate ?? '')
                  return (
                    <WalletVaultGroup
                      key={wallet}
                      wallet={wallet}
                      rows={getSavedPortfolioVaultRows({ positions: group.rows, ...vaultRowOptions })}
                      emptyMessage={getEmptyPositionsMessage(Boolean(query?.isPending), group.fullyValuedWallets === 1)}
                      date={settledDate ?? ''}
                      timeframe={fetchTimeframe}
                      sortDirection={sortDirection}
                    />
                  )
                })
              ) : (
                <SavedWalletVaultRows
                  rows={rows}
                  wallets={wallets}
                  growthByVault={growthByVault}
                  isGrowthLoading={growth.isPending}
                  sortBy={sortBy}
                  sortDirection={sortDirection}
                />
              )}
            </div>
          </div>
        ) : isConnectedView && !loadingPositions && combined.fullyValuedWallets === wallets.length ? (
          <EmptySectionCard
            title="No vault positions yet"
            description="Deposit into a Yearn vault to see it here."
            ctaLabel="Explore Vaults"
            ctaClassName="yearn--button--nextgen min-h-[44px] px-6"
            href="/vaults"
          />
        ) : (
          <EmptyState
            size="sm"
            title={getEmptyPositionsMessage(loadingPositions, combined.fullyValuedWallets === wallets.length)}
            icon={loadingPositions ? <YearnLogoSpinner className="size-10" logoClassName="size-6" /> : undefined}
          />
        )}
      </section>
      <SavedWalletOtherPositions
        wallets={wallets}
        groupByWallet={showWalletGroups}
        isConnectedView={isConnectedView}
        sortBy={sortBy}
        sortDirection={sortDirection}
        onSort={sortPositions}
      />
      {breakdownPoint ? (
        <PortfolioHistoryBreakdownModal
          point={breakdownPoint}
          latestSettledDate={settledDate}
          isBundle={isBundle}
          isOpen={isBreakdownOpen}
          onClose={() => setIsBreakdownOpen(false)}
        />
      ) : null}
    </div>
  )
}
