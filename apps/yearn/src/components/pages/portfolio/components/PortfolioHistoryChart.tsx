import { usePlausible } from '@hooks/usePlausible'
import { toPortfolioGrowthContributionPoint } from '@pages/portfolio/utils/portfolioGrowthContributions'
import type { ChartConfig } from '@pages/vaults/components/detail/charts/ChartPrimitives'
import { ChartContainer, ChartTooltip } from '@pages/vaults/components/detail/charts/ChartPrimitives'
import {
  CHART_WITH_AXES_MARGIN,
  CHART_Y_AXIS_TICK_MARGIN,
  CHART_Y_AXIS_TICK_STYLE,
  CHART_Y_AXIS_WIDTH
} from '@pages/vaults/components/detail/charts/chartLayout'
import { getVaultAddress } from '@pages/vaults/domain/kongVaultSelectors'
import {
  formatChartMonthYearLabel,
  formatChartTooltipDate,
  formatChartWeekLabel,
  getChartMonthlyTicks,
  getChartWeeklyTicks,
  getTimeframeLimit
} from '@pages/vaults/utils/charts'
import { YearnLogoSpinner } from '@shared/components/YearnLogoSpinner'
import { useWeb3 } from '@shared/contexts/useWeb3'
import { useYearn } from '@shared/contexts/useYearn'
import { IconChevron } from '@shared/icons/IconChevron'
import { cl, formatPercent, formatUSD, SELECTOR_BAR_STYLES } from '@shared/utils'
import { getVaultName as getDisplayVaultName } from '@shared/utils/helpers'
import { PLAUSIBLE_EVENTS } from '@shared/utils/plausible'
import Link from 'next/link'
import type { ReactElement } from 'react'
import { useEffect, useId, useMemo, useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts'
import type { AxisDomain } from 'recharts/types/util/types'
import { filterVisiblePortfolioVaultSeries } from '../hooks/portfolioVisibility'
import type {
  TPortfolioDailyCashFlow,
  TPortfolioHistoryChartData,
  TPortfolioHistoryDenomination,
  TPortfolioProtocolReturnHistoryChartData,
  TPortfolioProtocolReturnHistoryFamilySeries,
  TPortfolioProtocolReturnHistorySummary
} from '../types/api'
import { PortfolioGrowthContributionsChart } from './PortfolioGrowthContributionsChart'
import { PortfolioHistoryBreakdownModal } from './PortfolioHistoryBreakdownModal'

export type TPortfolioHistoryChartTimeframe = '30d' | '90d' | '1y' | 'all'
export type TPortfolioHistoryChartTab = 'balance' | 'growth' | 'annualized'
export type TGrowthDisplayMode = 'index' | 'usd' | 'eth'

type TPortfolioHistoryChartProps = {
  balanceData: TPortfolioHistoryChartData | null
  cashFlows?: TPortfolioDailyCashFlow[]
  openingNetDeposits?: number | null
  netDepositsExcludedVaultCount?: number
  protocolReturnData: TPortfolioProtocolReturnHistoryChartData | null
  protocolReturnSummary: TPortfolioProtocolReturnHistorySummary | null
  protocolReturnFamilySeries: TPortfolioProtocolReturnHistoryFamilySeries
  denomination: TPortfolioHistoryDenomination
  timeframe: TPortfolioHistoryChartTimeframe
  activeTab: TPortfolioHistoryChartTab
  growthDisplayModeOverride: TGrowthDisplayMode | null
  onGrowthDisplayModeOverrideChange: (mode: TGrowthDisplayMode | null) => void
  balanceIsLoading: boolean
  balanceIsEmpty?: boolean
  balanceError?: Error | null
  protocolReturnIsLoading: boolean
  protocolReturnIsEmpty?: boolean
  protocolReturnError?: Error | null
  embedded?: boolean
  reserveControlSpace?: boolean
  loadingProgress?: {
    progress: number
    message: string
    detail: string | null
  } | null
  className?: string
}

type TChartPoint = {
  date: string
  value: number | null
  isLive?: boolean
  netDeposits?: number | null
}

type TPortfolioHistoryTooltipProps = {
  active?: boolean
  payload?: Array<{
    value?: unknown
    payload?: {
      date?: string
      value?: unknown
      isLive?: boolean
      netDeposits?: number | null
      [key: string]: unknown
    }
  }>
}

type TActiveChartState = {
  activeLabel?: string | number
}

const NON_NEGATIVE_AUTO_DOMAIN: AxisDomain = [
  (dataMin: number) => (Number.isFinite(dataMin) && dataMin < 0 ? dataMin : 0),
  (dataMax: number) => (Number.isFinite(dataMax) ? dataMax : 0)
]
const EVEN_Y_AXIS_TICK_COUNT = 5
const Y_AXIS_ZERO_EPSILON = 1e-9
const Y_AXIS_HEADROOM_MULTIPLIER = 1.05

function getNiceCeiling(value: number, intervals: number): number {
  const roughStep = value / intervals
  const magnitude = 10 ** Math.floor(Math.log10(roughStep))
  const normalizedStep = roughStep / magnitude
  const niceStep =
    normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 2.5 ? 2.5 : normalizedStep <= 5 ? 5 : 10

  return niceStep * magnitude * intervals
}

function buildNonNegativeEvenTicks(values: Array<number | null | undefined>, floor = 0): number[] | undefined {
  const finiteValues = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))

  if (!finiteValues.length || finiteValues.some((value) => value < -Y_AXIS_ZERO_EPSILON)) {
    return undefined
  }

  const maxValue = Math.max(...finiteValues)
  if (maxValue <= floor) {
    return [floor]
  }

  const intervals = EVEN_Y_AXIS_TICK_COUNT - 1
  const ceiling = floor + getNiceCeiling((maxValue - floor) * Y_AXIS_HEADROOM_MULTIPLIER, intervals)

  return Array.from({ length: EVEN_Y_AXIS_TICK_COUNT }, (_, index) => floor + ((ceiling - floor) * index) / intervals)
}

type TPortfolioHistoryChartControlsProps = {
  activeTab: TPortfolioHistoryChartTab
  onActiveTabChange: (tab: TPortfolioHistoryChartTab) => void
  denomination: TPortfolioHistoryDenomination
  onDenominationChange: (denomination: TPortfolioHistoryDenomination) => void
  timeframe: TPortfolioHistoryChartTimeframe
  onTimeframeChange: (timeframe: TPortfolioHistoryChartTimeframe) => void
  resolvedGrowthDisplayMode: TGrowthDisplayMode
  onGrowthDisplayModeOverrideChange: (mode: TGrowthDisplayMode | null) => void
  children?: ReactElement
  className?: string
}

const CHART_TABS: Array<{ id: TPortfolioHistoryChartTab; label: string }> = [
  { id: 'balance', label: 'Balance' },
  { id: 'growth', label: 'Growth' },
  { id: 'annualized', label: 'Annualized %' }
]
const TIMEFRAME_OPTIONS: Array<{ id: TPortfolioHistoryChartTimeframe; label: string }> = [
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: '1y', label: '1Y' },
  { id: 'all', label: 'ALL' }
]
const GROWTH_DISPLAY_MODES: Array<{ id: TGrowthDisplayMode; label: string }> = [
  { id: 'index', label: 'Index' },
  { id: 'usd', label: 'USD' },
  { id: 'eth', label: 'ETH' }
]
const PORTFOLIO_CHART_MARGIN = {
  ...CHART_WITH_AXES_MARGIN,
  bottom: 4
}

const EXAMPLE_PORTFOLIO_USD_DATA: TPortfolioHistoryChartData = [
  { date: '2025-05-01', value: 1800 },
  { date: '2025-06-01', value: 2600 },
  { date: '2025-07-01', value: 2450 },
  { date: '2025-08-01', value: 3900 },
  { date: '2025-09-01', value: 5100 },
  { date: '2025-10-01', value: 6800 },
  { date: '2025-11-01', value: 6400 },
  { date: '2025-12-01', value: 8900 },
  { date: '2026-01-01', value: 10450 },
  { date: '2026-02-01', value: 12100 },
  { date: '2026-03-01', value: 14800 },
  { date: '2026-04-01', value: 17250 }
]

function formatBalanceValue(value: number, denomination: TPortfolioHistoryDenomination): string {
  if (denomination === 'eth') {
    return `${value.toFixed(value >= 100 ? 2 : value >= 1 ? 3 : 4)} ETH`
  }

  return formatUSD(value, 2, 2)
}

function formatSignedBalanceValue(
  value: number,
  denomination: TPortfolioHistoryDenomination,
  showPositiveSign = true
): string {
  const sign = value < 0 ? '−' : value > 0 && showPositiveSign ? '+' : ''
  return `${sign}${formatBalanceValue(Math.abs(value), denomination)}`
}

function formatEthValue(value: number): string {
  const absoluteValue = Math.abs(value)
  const formattedValue =
    absoluteValue >= 100
      ? absoluteValue.toFixed(2)
      : absoluteValue >= 1
        ? absoluteValue.toFixed(3)
        : absoluteValue.toFixed(4)

  return `${formattedValue} ETH`
}

function formatGrowthValue(value: number, mode: TGrowthDisplayMode): string {
  if (mode === 'eth') {
    const absolute = formatEthValue(value)
    if (value > 0) {
      return `+${absolute}`
    }
    if (value < 0) {
      return `-${absolute}`
    }
    return absolute
  }

  const absolute = formatUSD(Math.abs(value), 2, 2)
  if (value > 0) {
    return `+${absolute}`
  }
  if (value < 0) {
    return `-${absolute}`
  }
  return absolute
}

function formatReturnValue(value: number): string {
  const absolute = formatPercent(Math.abs(value), 2, 2, 10_000)
  if (value > 0) {
    return `+${absolute}`
  }
  if (value < 0) {
    return `-${absolute}`
  }
  return absolute
}

function formatIndexValue(value: number): string {
  return value >= 1000 ? value.toFixed(0) : value >= 100 ? value.toFixed(1) : value.toFixed(2)
}

function rebaseIndexPoints(points: TChartPoint[]): TChartPoint[] {
  const baseValue = points.find(
    (point): point is { date: string; value: number } =>
      typeof point.value === 'number' && Number.isFinite(point.value) && point.value !== 0
  )?.value

  if (!baseValue) {
    return points
  }

  return points.map((point) => ({
    date: point.date,
    value:
      typeof point.value === 'number' && Number.isFinite(point.value) ? (point.value / baseValue) * 100 : point.value
  }))
}

function rebaseDeltaPoints(points: TChartPoint[]): TChartPoint[] {
  const basePoint = points.find(
    (point): point is TChartPoint & { value: number } => typeof point.value === 'number' && Number.isFinite(point.value)
  )

  if (!basePoint) {
    return points
  }

  return points.map((point) => ({
    ...point,
    value: typeof point.value === 'number' && Number.isFinite(point.value) ? point.value - basePoint.value : point.value
  }))
}

function PortfolioChartDropdown<TValue extends string>({
  label,
  value,
  options,
  onChange,
  className
}: {
  label: string
  value: TValue | ''
  options: Array<{ id: TValue; label: string }>
  onChange: (value: TValue) => void
  className?: string
}): ReactElement {
  return (
    <label className={cl('relative', className ?? 'min-w-[92px]')}>
      <span className={'sr-only'}>{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as TValue)}
        className={cl(
          'h-10 w-full appearance-none rounded-lg border border-border bg-surface-secondary py-2 pr-8 pl-3 md:h-8 md:py-1',
          'text-xs font-semibold uppercase text-text-primary shadow-inner transition-colors',
          'hover:border-text-tertiary focus:border-primary focus:outline-none'
        )}
        aria-label={label}
      >
        {value === '' ? (
          <option value={''} disabled>
            {'Value'}
          </option>
        ) : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <IconChevron
        className={'pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-text-secondary'}
      />
    </label>
  )
}

function PortfolioHistoryChartLoading({
  serverProgress
}: {
  serverProgress?: TPortfolioHistoryChartProps['loadingProgress']
}): ReactElement {
  const displayedMessage = serverProgress?.message ?? 'Building portfolio history'
  const detail = serverProgress?.detail

  return (
    <div
      className={
        'flex h-full min-h-[240px] flex-col items-center justify-center gap-3 px-4 py-12 text-sm text-text-secondary sm:px-6 sm:py-16'
      }
    >
      <YearnLogoSpinner className={'size-12'} logoClassName={'size-8'} />
      <span>{displayedMessage}</span>
      {detail ? <span className={'text-xs text-text-tertiary'}>{detail}</span> : null}
      {serverProgress ? (
        <div
          className={'h-1.5 w-full max-w-[240px] overflow-hidden rounded-full bg-border'}
          role={'progressbar'}
          aria-label={displayedMessage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={serverProgress.progress}
        >
          <div
            className={'h-full rounded-full bg-primary transition-[width] duration-700 ease-out'}
            style={{ width: `${serverProgress.progress}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}

export function PortfolioHistoryChartControls({
  activeTab,
  onActiveTabChange,
  denomination,
  onDenominationChange,
  timeframe,
  onTimeframeChange,
  resolvedGrowthDisplayMode,
  onGrowthDisplayModeOverrideChange,
  children,
  className
}: TPortfolioHistoryChartControlsProps): ReactElement {
  const trackEvent = usePlausible()
  const unitOptions = GROWTH_DISPLAY_MODES.map((mode) => {
    const isAvailable = activeTab === 'balance' ? mode.id !== 'index' : activeTab === 'growth'
    const isActive =
      activeTab === 'balance'
        ? denomination === mode.id
        : activeTab === 'growth'
          ? resolvedGrowthDisplayMode === mode.id
          : false

    return { ...mode, isActive, isAvailable }
  })
  const valueTypeOptions = unitOptions
    .filter((mode) => mode.isAvailable)
    .map((mode) => ({
      id: mode.id,
      label: mode.label
    }))
  const activeUnitValue = unitOptions.find((mode) => mode.isActive)?.id ?? ''
  const shouldShowValueTypeSelector = activeTab !== 'annualized'

  const handleValueTypeChange = (mode: TGrowthDisplayMode): void => {
    if (activeTab === 'balance') {
      if (mode === 'usd' || mode === 'eth') {
        onDenominationChange(mode)
      }
      return
    }

    if (activeTab === 'growth') {
      if (mode === 'index' || mode === 'usd' || mode === 'eth') {
        onGrowthDisplayModeOverrideChange(mode)
      }
      return
    }
  }

  const handleChartTabChange = (tab: TPortfolioHistoryChartTab): void => {
    if (tab !== activeTab) {
      trackEvent(PLAUSIBLE_EVENTS.PORTFOLIO_HISTORY_TAB_SELECT, {
        props: {
          fromTab: activeTab,
          tab,
          timeframe
        }
      })
    }
    onActiveTabChange(tab)
    if (tab === 'growth') {
      onGrowthDisplayModeOverrideChange('usd')
    }
  }

  return (
    <div className={cl('relative min-h-0', className)}>
      <div className={'absolute inset-x-0 top-0 z-10 flex items-center gap-2 p-4 md:justify-between md:px-6'}>
        <PortfolioChartDropdown
          label={'Chart type'}
          value={activeTab}
          options={CHART_TABS}
          onChange={handleChartTabChange}
          className={'min-w-[140px] flex-1 md:hidden'}
        />
        <div className={cl('hidden items-center gap-1 md:flex md:w-auto', SELECTOR_BAR_STYLES.container)}>
          {CHART_TABS.map((tab) => (
            <button
              key={tab.id}
              type={'button'}
              onClick={() => handleChartTabChange(tab.id)}
              className={cl(
                'flex-1 md:flex-initial rounded-sm px-2 md:px-3 py-2 md:py-1 text-xs font-semibold transition-all',
                'min-h-[36px] md:min-h-0 active:scale-[0.98]',
                SELECTOR_BAR_STYLES.buttonBase,
                activeTab === tab.id ? SELECTOR_BAR_STYLES.buttonActive : SELECTOR_BAR_STYLES.buttonInactive
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className={'flex shrink-0 items-center justify-end gap-2 md:w-auto'}>
          <PortfolioChartDropdown
            label={'Chart timeframe'}
            value={timeframe}
            options={TIMEFRAME_OPTIONS}
            onChange={onTimeframeChange}
            className={'min-w-[76px]'}
          />
          {shouldShowValueTypeSelector ? (
            <PortfolioChartDropdown
              label={'Asset value type'}
              value={activeUnitValue}
              options={valueTypeOptions}
              onChange={handleValueTypeChange}
            />
          ) : null}
        </div>
      </div>
      {children}
    </div>
  )
}

function getPortfolioVaultSeriesLabel(
  series: TPortfolioProtocolReturnHistoryFamilySeries[number],
  labelByVaultKey: Record<string, string>
): string {
  return (
    labelByVaultKey[`${series.chainId}:${series.vaultAddress.toLowerCase()}`] ??
    series.symbol ??
    `${series.vaultAddress.slice(0, 6)}…${series.vaultAddress.slice(-4)}`
  )
}

function PortfolioHistoryTooltip({
  active,
  payload,
  activeTab,
  denomination,
  growthDisplayMode,
  netDepositsCoverageLabel
}: TPortfolioHistoryTooltipProps & {
  activeTab: TPortfolioHistoryChartTab
  denomination: TPortfolioHistoryDenomination
  growthDisplayMode: TGrowthDisplayMode
  netDepositsCoverageLabel?: string
}): ReactElement | null {
  if (!active || !payload?.length) {
    return null
  }

  const point = payload[0]?.payload
  const date = point?.date
  const value = Number(point?.value ?? payload[0]?.value ?? 0)

  if (!date) {
    return null
  }

  const netDeposits = point.netDeposits
  const formattedValue =
    activeTab === 'balance'
      ? formatBalanceValue(value, denomination)
      : activeTab === 'growth'
        ? growthDisplayMode === 'index'
          ? formatIndexValue(value)
          : formatGrowthValue(value, growthDisplayMode)
        : formatReturnValue(value)

  return (
    <div
      className={
        'pointer-events-none flex min-w-[13rem] flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3 shadow-xl'
      }
    >
      <div className={'flex flex-col gap-0.5'}>
        <span className={'text-xs font-medium uppercase tracking-[0.12em] text-text-tertiary'}>
          {formatChartTooltipDate(date)}
        </span>
        <span className={'flex justify-between gap-3 text-sm font-semibold text-text-primary'}>
          {activeTab === 'balance' ? <span>{'Balance'}</span> : null}
          <span className={'whitespace-nowrap tabular-nums'}>{formattedValue}</span>
        </span>
        {netDeposits !== undefined ? (
          <span className={'flex justify-between gap-3 text-xs text-text-secondary'}>
            <span>{'Net deposits'}</span>
            <span className={'whitespace-nowrap font-mono tabular-nums'}>
              {netDeposits === null ? '—' : formatSignedBalanceValue(netDeposits, denomination, false)}
            </span>
          </span>
        ) : null}
      </div>
      {typeof netDeposits === 'number' && !netDepositsCoverageLabel ? (
        <div className={'flex justify-between gap-3 border-t border-border pt-2 text-xs font-medium'}>
          <span>{'Gain / loss'}</span>
          <span className={'whitespace-nowrap font-mono tabular-nums'}>
            {formatSignedBalanceValue(value - netDeposits, denomination)}
          </span>
        </div>
      ) : netDeposits === null ? (
        <p className={'text-xs text-text-secondary'}>{'Some flows couldn’t be valued.'}</p>
      ) : null}
      {netDeposits !== undefined && netDepositsCoverageLabel ? (
        <p className={'text-xs text-text-secondary'}>{`${netDepositsCoverageLabel} from net deposits.`}</p>
      ) : null}
      {activeTab === 'balance' ? (
        <span className={'text-xs font-medium text-text-secondary'}>
          {value > 0 && !point?.isLive ? 'Click to see breakdown' : 'No breakdown available for this point'}
        </span>
      ) : null}
    </div>
  )
}

function getEmptyMessage(activeTab: TPortfolioHistoryChartTab, growthDisplayMode: TGrowthDisplayMode): string {
  if (activeTab === 'growth') {
    return growthDisplayMode === 'index'
      ? 'No growth index history available'
      : growthDisplayMode === 'eth'
        ? 'No ETH-equivalent protocol growth history available'
        : 'No protocol growth history available'
  }

  if (activeTab === 'annualized') {
    return 'No annualized return history available'
  }

  return 'No holdings history available'
}

export function PortfolioHistoryChart({
  balanceData,
  cashFlows,
  openingNetDeposits,
  netDepositsExcludedVaultCount,
  protocolReturnData,
  protocolReturnSummary,
  protocolReturnFamilySeries,
  denomination,
  timeframe,
  activeTab,
  growthDisplayModeOverride,
  onGrowthDisplayModeOverrideChange,
  balanceIsLoading,
  balanceIsEmpty = false,
  balanceError,
  protocolReturnIsLoading,
  protocolReturnIsEmpty = false,
  protocolReturnError,
  embedded = false,
  reserveControlSpace = true,
  loadingProgress,
  className
}: TPortfolioHistoryChartProps): ReactElement {
  const trackEvent = usePlausible()
  const { address } = useWeb3()
  const { allVaults } = useYearn()
  const [hoveredBreakdownDate, setHoveredBreakdownDate] = useState<string | null>(null)
  const [selectedBreakdownDate, setSelectedBreakdownDate] = useState<string | null>(null)
  const [isBreakdownModalOpen, setIsBreakdownModalOpen] = useState(false)
  const gradientId = useId().replace(/:/g, '')
  const resolvedGrowthDisplayMode =
    growthDisplayModeOverride ?? protocolReturnSummary?.recommendedGrowthDisplay ?? 'index'

  useEffect(() => {
    onGrowthDisplayModeOverrideChange(activeTab === 'growth' ? 'usd' : null)
  }, [activeTab, address, onGrowthDisplayModeOverrideChange])

  const sectionClassName = embedded
    ? reserveControlSpace
      ? 'flex h-full min-h-[260px] flex-col bg-surface px-5 pt-16 pb-2 md:min-h-0 md:px-6 md:pt-16 md:pb-3'
      : 'flex h-full min-h-0 flex-col bg-surface p-5 md:p-6'
    : 'flex h-full flex-col gap-4 rounded-lg border border-border bg-surface p-6'

  const filteredBalanceData = useMemo<TChartPoint[]>(() => {
    if (!balanceData) {
      return []
    }

    const limit = getTimeframeLimit(timeframe)
    const startIndex = Math.max(0, balanceData.length - limit)
    const cashFlowsByDate = new Map(cashFlows?.map((flow) => [flow.date, flow]))
    const deposits = { total: openingNetDeposits }
    return balanceData
      .map((point) => {
        if (!cashFlows || point.isLive) {
          return point
        }

        const dailyFlow = cashFlowsByDate.get(point.date)
        if (dailyFlow && typeof deposits.total === 'number') {
          deposits.total = dailyFlow.isComplete ? deposits.total + (dailyFlow.inflow - dailyFlow.outflow) : null
        }
        return { ...point, netDeposits: deposits.total }
      })
      .slice(startIndex)
  }, [balanceData, cashFlows, openingNetDeposits, timeframe])
  const showNetDeposits =
    activeTab === 'balance' &&
    filteredBalanceData.some((point) => typeof point.netDeposits === 'number' && point.netDeposits !== 0)
  const netDepositsCoverageLabel = netDepositsExcludedVaultCount
    ? `${netDepositsExcludedVaultCount} ${netDepositsExcludedVaultCount === 1 ? 'vault' : 'vaults'} excluded`
    : undefined

  const filteredGrowthAmountData = useMemo<TChartPoint[]>(() => {
    if (!protocolReturnData) {
      return []
    }

    const limit = getTimeframeLimit(timeframe)
    const points =
      !Number.isFinite(limit) || limit >= protocolReturnData.length
        ? protocolReturnData
        : protocolReturnData.slice(-limit)

    return rebaseDeltaPoints(
      points.map((point) => ({
        date: point.date,
        value: resolvedGrowthDisplayMode === 'eth' ? point.growthWeightEth : point.growthWeightUsd
      }))
    )
  }, [protocolReturnData, resolvedGrowthDisplayMode, timeframe])

  const filteredRawGrowthIndexData = useMemo<TChartPoint[]>(() => {
    if (!protocolReturnData) {
      return []
    }

    const limit = getTimeframeLimit(timeframe)
    const points =
      !Number.isFinite(limit) || limit >= protocolReturnData.length
        ? protocolReturnData
        : protocolReturnData.slice(-limit)

    return points.map((point) => ({
      date: point.date,
      value: point.growthIndex
    }))
  }, [protocolReturnData, timeframe])
  const filteredGrowthIndexData = useMemo(
    () => rebaseIndexPoints(filteredRawGrowthIndexData),
    [filteredRawGrowthIndexData]
  )
  const growthIndexContributionScale = useMemo(() => {
    const baseValue = filteredRawGrowthIndexData.find(
      (point): point is { date: string; value: number } =>
        typeof point.value === 'number' && Number.isFinite(point.value) && point.value !== 0
    )?.value

    return baseValue ? 100 / baseValue : 1
  }, [filteredRawGrowthIndexData])

  const filteredAnnualizedReturnData = useMemo<TChartPoint[]>(() => {
    if (!protocolReturnData) {
      return []
    }

    const limit = getTimeframeLimit(timeframe)
    const points =
      !Number.isFinite(limit) || limit >= protocolReturnData.length
        ? protocolReturnData
        : protocolReturnData.slice(-limit)

    return points.map((point) => ({
      date: point.date,
      value: point.annualizedProtocolReturnPct
    }))
  }, [protocolReturnData, timeframe])

  const familyLabelByVaultKey = useMemo<Record<string, string>>(() => {
    return Object.values(allVaults).reduce<Record<string, string>>((labels, vault) => {
      labels[`${vault.chainId}:${getVaultAddress(vault).toLowerCase()}`] = getDisplayVaultName(vault)
      return labels
    }, {})
  }, [allVaults])
  const visibleProtocolReturnFamilySeries = useMemo(
    () => filterVisiblePortfolioVaultSeries(protocolReturnFamilySeries, Object.values(allVaults)),
    [allVaults, protocolReturnFamilySeries]
  )
  const growthContributionFamilySeries = useMemo(
    () =>
      visibleProtocolReturnFamilySeries.map((series) => ({
        chainId: series.chainId,
        vaultAddress: series.vaultAddress,
        label: getPortfolioVaultSeriesLabel(series, familyLabelByVaultKey),
        dataPoints: series.dataPoints.map((point) => {
          if (resolvedGrowthDisplayMode === 'index') {
            return {
              timestamp: point.timestamp,
              value:
                point.growthIndexContribution === null
                  ? null
                  : point.growthIndexContribution * growthIndexContributionScale
            }
          }

          return toPortfolioGrowthContributionPoint(point, resolvedGrowthDisplayMode)
        })
      })),
    [familyLabelByVaultKey, growthIndexContributionScale, resolvedGrowthDisplayMode, visibleProtocolReturnFamilySeries]
  )

  const activeData =
    activeTab === 'balance'
      ? filteredBalanceData
      : activeTab === 'growth'
        ? resolvedGrowthDisplayMode === 'index'
          ? filteredGrowthIndexData
          : filteredGrowthAmountData
        : filteredAnnualizedReturnData
  const activeIsLoading = activeTab === 'balance' ? balanceIsLoading : protocolReturnIsLoading
  const activeIsEmpty = activeTab === 'balance' ? balanceIsEmpty : protocolReturnIsEmpty
  const activeError = activeTab === 'balance' ? balanceError : protocolReturnError
  const activeHasRenderableValue = activeData.some((point) => point.value !== null)
  const growthIsPartial = activeTab === 'growth' && protocolReturnSummary?.growthIsPartial?.[resolvedGrowthDisplayMode]
  const annualizedIsPartial = activeTab === 'annualized' && protocolReturnSummary?.growthIsPartial?.usd
  const growthLabel = resolvedGrowthDisplayMode === 'index' ? 'Index' : resolvedGrowthDisplayMode.toUpperCase()
  const yAxisFloor = activeTab === 'growth' && resolvedGrowthDisplayMode === 'index' ? 100 : 0
  const yAxisTicks = useMemo(
    () =>
      buildNonNegativeEvenTicks(
        activeData.flatMap((point) => [point.value, point.netDeposits]),
        yAxisFloor
      ),
    [activeData, yAxisFloor]
  )
  const yAxisDomain = useMemo<AxisDomain>(
    () => (yAxisTicks ? [yAxisFloor, yAxisTicks.at(-1) ?? yAxisFloor] : NON_NEGATIVE_AUTO_DOMAIN),
    [yAxisFloor, yAxisTicks]
  )
  const tickSourceData = activeData

  const isShortTimeframe = timeframe === '30d'
  const ticks = useMemo(
    () => (isShortTimeframe ? getChartWeeklyTicks(tickSourceData) : getChartMonthlyTicks(tickSourceData)),
    [tickSourceData, isShortTimeframe]
  )
  const tickFormatter = isShortTimeframe ? formatChartWeekLabel : formatChartMonthYearLabel

  const formatValueTick = (value: number | string, index?: number) => {
    const numericValue = Number(value)
    if (index === 0 && (activeTab !== 'balance' || numericValue >= 0)) {
      return ''
    }

    const absoluteValue = Math.abs(numericValue)
    if (numericValue === 0) {
      return ''
    }

    if (activeTab === 'balance') {
      if (denomination === 'eth') {
        if (absoluteValue >= 1_000) {
          return `${numericValue < 0 ? '-' : ''}${(absoluteValue / 1_000).toFixed(1)}k`
        }
        return numericValue >= 10 || numericValue <= -10 ? numericValue.toFixed(0) : numericValue.toFixed(2)
      }

      if (absoluteValue >= 1_000_000) {
        return `${numericValue < 0 ? '-' : ''}$${(absoluteValue / 1_000_000).toFixed(1)}M`
      }
      if (absoluteValue >= 1_000) {
        return `${numericValue < 0 ? '-' : ''}$${(absoluteValue / 1_000).toFixed(1)}k`
      }
      return `${numericValue < 0 ? '-' : ''}$${absoluteValue.toFixed(0)}`
    }

    if (activeTab === 'growth') {
      if (resolvedGrowthDisplayMode === 'index') {
        return formatIndexValue(numericValue)
      }

      if (resolvedGrowthDisplayMode === 'eth') {
        if (absoluteValue >= 1_000) {
          return `${numericValue < 0 ? '-' : ''}${(absoluteValue / 1_000).toFixed(1)}k`
        }

        return absoluteValue >= 10
          ? `${numericValue.toFixed(1)}`
          : absoluteValue >= 1
            ? `${numericValue.toFixed(2)}`
            : `${numericValue.toFixed(3)}`
      }

      if (absoluteValue >= 1_000_000) {
        return `${numericValue < 0 ? '-' : ''}$${(absoluteValue / 1_000_000).toFixed(1)}M`
      }
      if (absoluteValue >= 1_000) {
        return `${numericValue < 0 ? '-' : ''}$${(absoluteValue / 1_000).toFixed(1)}k`
      }
      return `${numericValue < 0 ? '-' : ''}$${absoluteValue.toFixed(0)}`
    }

    if (absoluteValue >= 1000) {
      return `${numericValue.toFixed(0)}%`
    }
    if (absoluteValue >= 10) {
      return `${numericValue.toFixed(1)}%`
    }
    return `${numericValue.toFixed(2)}%`
  }

  const chartConfig = useMemo<ChartConfig>(() => {
    return {
      value: {
        label:
          activeTab === 'balance'
            ? denomination === 'eth'
              ? 'Total Value (ETH)'
              : 'Total Value (USD)'
            : activeTab === 'growth'
              ? resolvedGrowthDisplayMode === 'index'
                ? 'Growth Index'
                : resolvedGrowthDisplayMode === 'eth'
                  ? 'Protocol Growth (ETH)'
                  : 'Protocol Growth (USD)'
              : 'Protocol Return (%)',
        color: 'var(--chart-1)'
      }
    }
  }, [activeTab, denomination, resolvedGrowthDisplayMode])

  const exampleChartConfig = useMemo<ChartConfig>(() => {
    return {
      value: {
        label: denomination === 'eth' ? 'Example Value (ETH)' : 'Example Value (USD)',
        color: 'var(--chart-1)'
      }
    }
  }, [denomination])

  const exampleData = useMemo<TPortfolioHistoryChartData>(
    () =>
      denomination === 'eth'
        ? EXAMPLE_PORTFOLIO_USD_DATA.map((point) => ({ ...point, value: point.value / 2500 }))
        : EXAMPLE_PORTFOLIO_USD_DATA,
    [denomination]
  )

  const getBreakdownPoint = (date: string | null) => {
    if (!date || activeTab !== 'balance') {
      return null
    }

    const point = filteredBalanceData.find((balancePoint) => balancePoint.date === date) ?? null
    return point?.isLive ? null : point
  }

  const handleChartMouseMove = (state: TActiveChartState | undefined): void => {
    if (activeTab !== 'balance') {
      return
    }

    const nextDate = typeof state?.activeLabel === 'string' ? state.activeLabel : null
    setHoveredBreakdownDate((currentDate) => (currentDate === nextDate ? currentDate : nextDate))
  }

  const handleChartMouseLeave = (): void => {
    if (activeTab !== 'balance') {
      return
    }

    setHoveredBreakdownDate(null)
  }

  const handleChartClick = (state?: TActiveChartState): void => {
    if (activeTab !== 'balance') {
      return
    }

    const clickedDate = typeof state?.activeLabel === 'string' ? state.activeLabel : hoveredBreakdownDate
    const selectedPoint = getBreakdownPoint(clickedDate)
    if (!selectedPoint || Number(selectedPoint.value ?? 0) <= 0) {
      return
    }

    trackEvent(PLAUSIBLE_EVENTS.PORTFOLIO_HISTORY_BREAKDOWN_CLICK, {
      props: {
        denomination,
        timeframe
      }
    })
    setSelectedBreakdownDate(selectedPoint.date)
    setIsBreakdownModalOpen(true)
  }

  if (activeIsLoading) {
    return (
      <section className={cl(sectionClassName, className)}>
        <PortfolioHistoryChartLoading serverProgress={loadingProgress} />
      </section>
    )
  }

  if (activeError) {
    return (
      <section className={cl(sectionClassName, className)}>
        <div className={'flex min-h-[240px] items-center justify-center'}>
          <p className={'text-base text-text-secondary'}>
            {activeTab === 'balance'
              ? 'Unable to load holdings history right now'
              : 'Unable to load protocol return history right now'}
          </p>
        </div>
      </section>
    )
  }

  if (activeIsEmpty && activeTab === 'balance') {
    return (
      <section className={cl(sectionClassName, className)}>
        <div
          className={
            'relative h-[320px] overflow-hidden rounded-2xl border border-dashed border-border bg-surface-secondary sm:h-[280px]'
          }
        >
          <div className={'absolute inset-0 opacity-75'}>
            <ChartContainer config={exampleChartConfig} style={{ height: '100%', aspectRatio: 'unset' }}>
              <ComposedChart data={exampleData} margin={CHART_WITH_AXES_MARGIN}>
                <defs>
                  <linearGradient id={`${gradientId}-example`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray={'4 6'} stroke={'var(--color-border)'} />
                <XAxis
                  dataKey={'date'}
                  ticks={getChartMonthlyTicks(exampleData)}
                  tickFormatter={formatChartMonthYearLabel}
                  tick={{ fill: 'var(--color-text-tertiary)' }}
                  axisLine={{ stroke: 'var(--color-border)' }}
                  tickLine={{ stroke: 'var(--color-border)' }}
                />
                <YAxis
                  domain={[0, 'auto']}
                  tickFormatter={formatValueTick}
                  mirror
                  width={CHART_Y_AXIS_WIDTH}
                  tickMargin={CHART_Y_AXIS_TICK_MARGIN}
                  tick={{ ...CHART_Y_AXIS_TICK_STYLE, fill: 'var(--color-text-tertiary)' }}
                  axisLine={{ stroke: 'var(--color-border)' }}
                  tickLine={{ stroke: 'var(--color-border)' }}
                />
                <Area
                  type={'monotone'}
                  dataKey={'value'}
                  stroke="none"
                  fill={`url(#${gradientId}-example)`}
                  fillOpacity={1}
                  isAnimationActive={false}
                />
                <Line
                  type={'monotone'}
                  dataKey={'value'}
                  stroke={'var(--color-value)'}
                  strokeWidth={2}
                  strokeDasharray={'6 6'}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ChartContainer>
          </div>
          <div className={'absolute inset-0 bg-linear-to-b from-surface/90 via-surface/55 to-surface/90'} />
          <div
            className={
              'absolute inset-y-0 left-0 w-[68%] bg-linear-to-r from-surface via-surface/78 to-transparent blur-2xl sm:w-[54%]'
            }
          />
          <div className={'relative z-10 flex h-full flex-col justify-between p-6 sm:p-7'}>
            <div className={'max-w-lg'}>
              <h3 className={'mt-2 max-w-md text-2xl font-semibold tracking-tight text-text-primary sm:text-[1.5rem]'}>
                {
                  'Once you have a deposit in a Yearn Vault, you’ll see your portfolio balances and growth over time here.'
                }
              </h3>
            </div>
            <div className={'flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between'}>
              <Link href={'/vaults'} className={'yearn--button--nextgen min-h-[44px] px-5'} data-variant={'filled'}>
                {'Explore Vaults'}
              </Link>
            </div>
          </div>
        </div>
      </section>
    )
  }

  if (activeIsEmpty || activeData.length === 0 || !activeHasRenderableValue) {
    return (
      <section className={cl(sectionClassName, className)}>
        <div className={'flex min-h-[240px] items-center justify-center'}>
          <p className={'text-center text-base text-text-secondary'}>
            {growthIsPartial
              ? `${growthLabel} growth unavailable: vault valuation data is incomplete.`
              : annualizedIsPartial
                ? 'Annualized return unavailable: vault valuation data is incomplete.'
                : getEmptyMessage(activeTab, resolvedGrowthDisplayMode)}
          </p>
        </div>
      </section>
    )
  }

  if (activeTab === 'growth') {
    return (
      <section className={cl(sectionClassName, className)}>
        {growthIsPartial ? (
          <p className={'mb-2 text-xs text-text-secondary'}>
            {`Some vaults could not be valued. ${growthLabel} data may be partial.`}
          </p>
        ) : null}
        <div className={'min-h-0 flex-1'}>
          <PortfolioGrowthContributionsChart
            totalPoints={activeData}
            familySeries={growthContributionFamilySeries}
            timeframe={timeframe}
            mode={resolvedGrowthDisplayMode}
          />
        </div>
        <PortfolioHistoryBreakdownModal
          date={selectedBreakdownDate}
          isOpen={isBreakdownModalOpen}
          onClose={() => setIsBreakdownModalOpen(false)}
        />
      </section>
    )
  }

  return (
    <section className={cl(sectionClassName, className)}>
      {annualizedIsPartial ? (
        <p className={'mb-2 text-xs text-text-secondary'}>
          {'Some vaults could not be valued. Annualized return data may be partial.'}
        </p>
      ) : null}
      <div className={'relative min-h-0 flex-1'}>
        {showNetDeposits ? (
          <div
            className={
              'pointer-events-none absolute right-2 top-0 flex items-center gap-1.5 text-[11px] text-text-secondary'
            }
          >
            <span className={'w-3.5 border-t border-dashed border-current opacity-60'} />
            {netDepositsCoverageLabel ? `Net deposits · ${netDepositsCoverageLabel}` : 'Net deposits'}
          </div>
        ) : null}
        <ChartContainer
          config={chartConfig}
          style={{ height: '100%', aspectRatio: 'unset' }}
          className={
            activeTab === 'balance' && Number(getBreakdownPoint(hoveredBreakdownDate)?.value ?? 0) > 0
              ? 'cursor-pointer'
              : undefined
          }
        >
          <ComposedChart
            data={activeData}
            margin={PORTFOLIO_CHART_MARGIN}
            onMouseMove={handleChartMouseMove}
            onMouseLeave={handleChartMouseLeave}
            onClick={handleChartClick}
            accessibilityLayer={activeTab === 'balance' && Boolean(cashFlows)}
          >
            <defs>
              <linearGradient id={`${gradientId}-history`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.5} />
                <stop offset="95%" stopColor="var(--color-value)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey={'date'}
              ticks={ticks}
              tickFormatter={tickFormatter}
              tick={{ fill: 'var(--chart-axis)' }}
              axisLine={{ stroke: 'var(--chart-axis)' }}
              tickLine={{ stroke: 'var(--chart-axis)' }}
            />
            <YAxis
              domain={yAxisDomain}
              allowDataOverflow
              ticks={yAxisTicks}
              tickCount={EVEN_Y_AXIS_TICK_COUNT}
              interval={0}
              tickFormatter={formatValueTick}
              mirror
              width={CHART_Y_AXIS_WIDTH}
              tickMargin={CHART_Y_AXIS_TICK_MARGIN}
              tick={CHART_Y_AXIS_TICK_STYLE}
              axisLine={{ stroke: 'var(--chart-axis)' }}
              tickLine={{ stroke: 'var(--chart-axis)' }}
            />
            <Area
              type={'monotone'}
              dataKey={'value'}
              stroke="none"
              fill={`url(#${gradientId}-history)`}
              fillOpacity={1}
              connectNulls
              tooltipType={'none'}
              isAnimationActive={false}
            />
            {showNetDeposits ? (
              <Line
                type={'stepAfter'}
                dataKey={'netDeposits'}
                stroke={'var(--color-text-secondary)'}
                strokeOpacity={0.55}
                strokeWidth={1.5}
                strokeDasharray={'4 5'}
                dot={false}
                activeDot={false}
                tooltipType={'none'}
                isAnimationActive={false}
              />
            ) : null}
            <ChartTooltip
              cursor={{ stroke: 'var(--chart-cursor-line)', strokeWidth: 1 }}
              content={(props) => (
                <PortfolioHistoryTooltip
                  {...props}
                  activeTab={activeTab}
                  denomination={denomination}
                  growthDisplayMode={resolvedGrowthDisplayMode}
                  netDepositsCoverageLabel={netDepositsCoverageLabel}
                />
              )}
            />
            <Line
              type={'monotone'}
              dataKey={'value'}
              stroke="var(--color-value)"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0, fill: 'var(--color-value)' }}
              connectNulls
              isAnimationActive={false}
            />
          </ComposedChart>
        </ChartContainer>
      </div>
      <PortfolioHistoryBreakdownModal
        date={selectedBreakdownDate}
        isOpen={isBreakdownModalOpen}
        onClose={() => setIsBreakdownModalOpen(false)}
      />
    </section>
  )
}
