import { getVaultUserHistoryVaults } from '@pages/vaults/utils/vaultUserHistoryVaults'
import { formatUnits } from 'viem'
import { getBundleGrowthIdentity, loadBundleGrowthContext } from '@/server/lib/holdings/services/bundleGrowthContext'
import { normalizeTokenDecimals } from '@/server/lib/holdings/services/pnlShared'
import {
  fetchHistoricalPricesForTokenTimestamps,
  getChainPrefix,
  getHistoricalPriceFetchFailedBatches,
  getPriceAtTimestamp,
  normalizeToUtcDayEnd,
  type THistoricalPriceRequest
} from '@/server/lib/holdings/services/prices'
import { selectProtocolReturnFamilySeriesCandidates } from '@/server/lib/holdings/services/protocolReturnFamilySeries'
import { holdingsConfig } from '../config'
import type { VaultMetadata } from '../types'
import { getHistoricalHoldingsChart } from './aggregator'
import {
  type CachedProtocolReturnHistory,
  getCachedProtocolReturnHistorySnapshot,
  getProtocolReturnHistoryCacheKey,
  type ProtocolReturnHistoryCacheIdentity,
  saveCachedProtocolReturnHistory
} from './cache'
import {
  debugError,
  debugLog,
  getHoldingsProgressReporter,
  reportHoldingsProgress,
  type THoldingsProgressReporter,
  withHoldingsProgressReporter
} from './debug'
import { fetchActivityEventsByTransactionHashes } from './graphql'
import {
  findLastTimestampIndex,
  generateDailyTimestamps,
  generateDailyTimestampsFromRange,
  getIndexedShareBalanceAtTimestamp,
  type TPositionTimelineIndex,
  timestampToDateString,
  toSettledDayTimestamp
} from './holdings'
import { getPPS, getPpsFetchFailedVaults } from './kong'
import {
  deriveNestedVaultAssetPriceData,
  expandNestedVaultAssetPriceRequests,
  getNestedVaultPpsIdentifiersFromPriceRequests,
  mergeVaultIdentifiers,
  resolveNestedVaultTerminalAsset,
  resolveNestedVaultValuation,
  type TNestedVaultValuation
} from './nestedVaultPrices'
import { mergeAddressScopedRawPnlEventsWithTransactionActivity, projectBundleGrowthEvents } from './pnlEvents'
import { lowerCaseAddress, toVaultKey, ZERO } from './pnlShared'
import type { TRawPnlEvent } from './pnlTypes'
import {
  getLatestSettledHoldingsDayTimestamp,
  getSettledAddressScopedContext,
  getSettledPpsContext,
  getVaultIdentifiers,
  resolveSettledAddressScopedContext,
  selectEvents,
  type TSettledAddressScopedContext,
  type TSettledAddressScopedContextSource
} from './settledHoldingsContext'
import { getStakingVaultAddress } from './staking'

type TProtocolReturnIssue =
  | 'missing_metadata'
  | 'missing_pps'
  | 'missing_receipt_price'
  | 'missing_exit_price'
  | 'unmatched_exit'

type TProtocolReturnReceiptKind = 'deposit' | 'transfer_in'
type TProtocolReturnExitKind = 'withdrawal' | 'transfer_out'

const RECEIPT_PRICE_BUCKET_SECONDS = 24 * 60 * 60
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const ETHEREUM_WETH_ADDRESS = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const ETHEREUM_WETH_PRICE_KEY = `${getChainPrefix(1)}:${ETHEREUM_WETH_ADDRESS.toLowerCase()}`
const ETH_FAMILY_SYMBOLS = new Set([
  'ETH',
  'WETH',
  'STETH',
  'WSTETH',
  'RETH',
  'FRXETH',
  'SFRXETH',
  'EETH',
  'WEETH',
  'EZETH',
  'METH',
  'MSETH'
])

type TProtocolReturnLot = {
  shares: bigint
  baselineUnderlying: number
  receiptTimestamp: number
  receiptPriceUsd: number
  receiptPriceEth: number
  receiptPriceMissing: boolean
  receiptPriceEthMissing: boolean
  receiptKind: TProtocolReturnReceiptKind
  transactionHash: string
}

type TProtocolReturnConsumedLot = {
  shares: bigint
  baselineUnderlying: number
  receiptTimestamp: number
  receiptPriceUsd: number
  receiptPriceEth: number
  receiptPriceMissing: boolean
  receiptPriceEthMissing: boolean
}

type TProtocolReturnLedger = {
  chainId: number
  vaultAddress: string
  lots: TProtocolReturnLot[]
  baselineUnderlying: number
  baselineExposureUnderlyingSeconds: number
  baselineExposureWeightUsdSeconds: number
  realizedBaselineUnderlying: number
  realizedGrowthUnderlying: number
  realizedGrowthUsdAtExit: number
  unpricedRealizedGrowthUnderlying: number
  realizedBaselineWeightUsd: number
  realizedGrowthWeightUsd: number
  realizedGrowthWeightEth: number
  unmatchedExitShares: bigint
  unmatchedExitCount: number
  receiptCount: number
  exitCount: number
  deposits: number
  withdrawals: number
  transfersIn: number
  transfersOut: number
  missingMetadata: boolean
  missingPps: boolean
  missingReceiptPrice: boolean
  missingExitPrice: boolean
  missingReceiptEthPrice: boolean
  lastAccruedTimestamp: number | null
}

export type TSimpleReceiptPriceRequest = THistoricalPriceRequest

export type THoldingsPnLSimpleStatus = 'ok' | 'missing_metadata' | 'missing_pps' | 'missing_receipt_price' | 'partial'
export type TGrowthDisplay = 'usd' | 'eth' | 'index'
export type TGrowthDisplayReason = 'stable_dominant' | 'eth_dominant' | 'mixed'

export interface HoldingsPnLSimpleVault {
  chainId: number
  vaultAddress: string
  status: THoldingsPnLSimpleStatus
  issues: TProtocolReturnIssue[]
  shares: string
  sharesFormatted: number
  pricePerShare: number
  currentUnderlying: number | null
  baselineUnderlying: number
  baselineExposureUnderlyingYears: number
  baselineExposureWeightUsdYears: number
  realizedBaselineUnderlying: number
  unrealizedBaselineUnderlying: number
  realizedGrowthUnderlying: number
  unrealizedGrowthUnderlying: number | null
  realizedGrowthUsdAtExit: number
  unpricedRealizedGrowthUnderlying: number
  growthUnderlying: number | null
  baselineWeightUsd: number
  growthWeightUsd: number | null
  growthWeightEth: number | null
  realizedGrowthWeightUsd: number
  unrealizedGrowthWeightUsd: number | null
  protocolReturnPct: number | null
  annualizedProtocolReturnPct: number | null
  receiptCount: number
  exitCount: number
  deposits: number
  withdrawals: number
  transfersIn: number
  transfersOut: number
  unmatchedExitShares: string
  unmatchedExitSharesFormatted: number
  metadata: {
    symbol: string | null
    decimals: number
    assetDecimals: number
    tokenAddress: string | null
  }
}

export interface HoldingsPnLSimpleResponse {
  address: string
  version: 'all'
  generatedAt: string
  summary: {
    totalVaults: number
    completeVaults: number
    partialVaults: number
    baselineWeightUsd: number
    growthWeightUsd: number
    baselineExposureWeightUsdYears: number
    realizedGrowthWeightUsd: number
    unrealizedGrowthWeightUsd: number
    protocolReturnPct: number | null
    annualizedProtocolReturnPct: number | null
    isComplete: boolean
  }
  vaults: HoldingsPnLSimpleVault[]
}

export interface HoldingsPnLSimpleHistoryPoint {
  date: string
  timestamp: number
  growthWeightUsd: number | null
  growthWeightEth: number | null
  protocolReturnPct: number | null
  annualizedProtocolReturnPct: number | null
  growthIndex: number | null
  currentUnderlying?: number | null
  growthUnderlying?: number | null
  sharesFormatted?: number
  pricePerShare?: number
}

export interface HoldingsPnLSimpleHistoryFamilyPoint {
  timestamp: number
  growthWeightUsd: number | null
  growthWeightEth: number | null
  growthIndex: number | null
  growthIndexContribution: number | null
}

export interface HoldingsPnLSimpleHistoryFamilySeries {
  chainId: number
  vaultAddress: string
  symbol: string | null
  status: THoldingsPnLSimpleStatus
  dataPoints: HoldingsPnLSimpleHistoryFamilyPoint[]
}

export interface HoldingsPnLSimpleHistoryResponse {
  address: string
  version: 'all'
  timeframe: '1y' | 'all'
  generatedAt: string
  summary: {
    totalVaults: number
    completeVaults: number
    partialVaults: number
    recommendedGrowthDisplay: TGrowthDisplay
    recommendedGrowthDisplayReason: TGrowthDisplayReason
    openBaselineCompositionUsd: {
      stable: number
      ethFamily: number
      other: number
    }
    incompleteVaults?: Array<{
      chainId: number
      vaultAddress: string
      symbol: string | null
      tokenAddress: string | null
      status: Exclude<THoldingsPnLSimpleStatus, 'ok'>
      issues: TProtocolReturnIssue[]
    }>
    growthIsPartial?: Record<TGrowthDisplay, boolean>
    isComplete: boolean
  }
  dataPoints: HoldingsPnLSimpleHistoryPoint[]
  familySeries: HoldingsPnLSimpleHistoryFamilySeries[]
}

export interface HoldingsPortfolioGrowthVault {
  chainId: number
  vaultAddress: string
  status: THoldingsPnLSimpleStatus
  issues: TProtocolReturnIssue[]
  baselineUsd: number
  baselineExposureUsdYears: number
  growthUnderlying: number | null
  growthUsd: number | null
  growthPct: number | null
  annualizedProtocolReturnPct: number | null
  metadata: {
    symbol: string | null
    decimals: number
    assetDecimals: number
    tokenAddress: string | null
  }
}

export interface HoldingsPortfolioGrowthResponse {
  generatedAt: string
  summary: {
    totalVaults: number
    completeVaults: number
    partialVaults: number
    isComplete: boolean
  }
  vaults: HoldingsPortfolioGrowthVault[]
}

export interface HoldingsProtocolReturnPortfolioResponse {
  protocolReturn: HoldingsPnLSimpleHistoryResponse
  growth: HoldingsPortfolioGrowthResponse
}

type TProtocolReturnHistoryCalculation = {
  response: HoldingsPnLSimpleHistoryResponse
  growth: HoldingsPortfolioGrowthResponse
  vaults: TProtocolReturnVaultFilter[]
  failedPriceBatches: number
  failedPpsVaults: number
  failedMetadataVaults: number
}

type TProtocolReturnPriceFetchResult<TPriceData> = {
  priceData: TPriceData
  failedBatches: number
}

const SECONDS_PER_YEAR = 365 * 24 * 60 * 60

type TProtocolReturnVaultFilter = { chainId: number; vaultAddress: string }

type TProtocolReturnProgressSnapshot = Readonly<{
  progress: number
  message: string
  detail?: string | null
}>

type TInFlightProtocolReturnHistoryRequest = Readonly<{
  request: Promise<HoldingsProtocolReturnPortfolioResponse>
  subscribe: (reporter: THoldingsProgressReporter | undefined) => boolean
}>

const inFlightProtocolReturnHistoryRequests = new Map<string, TInFlightProtocolReturnHistoryRequest>()

function createProtocolReturnProgressBroadcaster(initialReporter: THoldingsProgressReporter | undefined): {
  report: THoldingsProgressReporter
  subscribe: TInFlightProtocolReturnHistoryRequest['subscribe']
} {
  const reporters = new Set(initialReporter ? [initialReporter] : [])
  const state: { latest?: TProtocolReturnProgressSnapshot } = {}
  const subscribe = (reporter: THoldingsProgressReporter | undefined): boolean => {
    if (!reporter) {
      return false
    }

    reporters.add(reporter)
    if (state.latest) {
      reporter(state.latest.progress, state.latest.message, state.latest.detail)
    } else {
      reporter(20, 'Reusing historical user data request', null)
    }
    return true
  }

  return {
    report: (progress, message, detail): void => {
      state.latest = { progress, message, detail }
      reporters.forEach((reporter) => {
        reporter(progress, message, detail)
      })
    },
    subscribe
  }
}

function emptyLedger(chainId: number, vaultAddress: string): TProtocolReturnLedger {
  return {
    chainId,
    vaultAddress,
    lots: [],
    baselineUnderlying: 0,
    baselineExposureUnderlyingSeconds: 0,
    baselineExposureWeightUsdSeconds: 0,
    realizedBaselineUnderlying: 0,
    realizedGrowthUnderlying: 0,
    realizedGrowthUsdAtExit: 0,
    unpricedRealizedGrowthUnderlying: 0,
    realizedBaselineWeightUsd: 0,
    realizedGrowthWeightUsd: 0,
    realizedGrowthWeightEth: 0,
    unmatchedExitShares: ZERO,
    unmatchedExitCount: 0,
    receiptCount: 0,
    exitCount: 0,
    deposits: 0,
    withdrawals: 0,
    transfersIn: 0,
    transfersOut: 0,
    missingMetadata: false,
    missingPps: false,
    missingReceiptPrice: false,
    missingExitPrice: false,
    missingReceiptEthPrice: false,
    lastAccruedTimestamp: null
  }
}

function formatAmount(value: bigint, decimals: number): number {
  return parseFloat(formatUnits(value, decimals))
}

function scaleNumber(value: number, numerator: bigint, denominator: bigint): number {
  return denominator === ZERO ? 0 : value * (Number(numerator) / Number(denominator))
}

function protocolReturnPct(growth: number | null, baseline: number): number | null {
  return growth !== null && baseline > 0 ? (growth / baseline) * 100 : null
}

function annualizedProtocolReturnPct(growth: number | null, exposureYears: number): number | null {
  return growth !== null && exposureYears > 0 ? (growth / exposureYears) * 100 : null
}

function advanceGrowthIndex(args: {
  previousIndex: number | null
  deltaGrowthWeightUsd: number
  capitalWeightUsd: number
}): number | null {
  if (args.capitalWeightUsd <= 0) {
    return args.previousIndex
  }

  // Link actual returns between cash flows; never extrapolate a short holding to a whole chart day.
  const nextIndex = (args.previousIndex ?? 100) * (1 + args.deltaGrowthWeightUsd / args.capitalWeightUsd)
  return Number.isFinite(nextIndex) ? nextIndex : args.previousIndex
}

function advanceVaultPerformanceIndex(args: {
  previousIndex: number | null
  previousPps: number | null
  currentPps: number | null
  wasOpen: boolean
  isOpen: boolean
}): number | null {
  if (args.previousIndex === null) {
    return args.isOpen ? 100 : null
  }

  if (
    !args.wasOpen ||
    args.previousPps === null ||
    args.previousPps <= 0 ||
    args.currentPps === null ||
    args.currentPps <= 0
  ) {
    return args.previousIndex
  }

  const nextIndex = args.previousIndex * (args.currentPps / args.previousPps)
  return Number.isFinite(nextIndex) ? nextIndex : args.previousIndex
}

function normalizeTokenSymbol(symbol: string | null | undefined): string {
  return String(symbol ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

function isEthFamilyMetadata(metadata: VaultMetadata | undefined): boolean {
  if (!metadata || metadata.category === 'stable') {
    return false
  }

  return ETH_FAMILY_SYMBOLS.has(normalizeTokenSymbol(metadata.token.symbol))
}

function classifyOpenBaselineBucket(metadata: VaultMetadata | undefined): 'stable' | 'ethFamily' | 'other' {
  if (metadata?.category === 'stable') {
    return 'stable'
  }

  if (isEthFamilyMetadata(metadata)) {
    return 'ethFamily'
  }

  return 'other'
}

function resolveRecommendedGrowthDisplay(composition: { stable: number; ethFamily: number; other: number }): {
  recommendedGrowthDisplay: TGrowthDisplay
  recommendedGrowthDisplayReason: TGrowthDisplayReason
} {
  const total = composition.stable + composition.ethFamily + composition.other

  if (total <= 0) {
    return {
      recommendedGrowthDisplay: 'index',
      recommendedGrowthDisplayReason: 'mixed'
    }
  }

  if (composition.stable / total >= 0.9) {
    return {
      recommendedGrowthDisplay: 'usd',
      recommendedGrowthDisplayReason: 'stable_dominant'
    }
  }

  if (composition.ethFamily / total >= 0.9) {
    return {
      recommendedGrowthDisplay: 'eth',
      recommendedGrowthDisplayReason: 'eth_dominant'
    }
  }

  return {
    recommendedGrowthDisplay: 'index',
    recommendedGrowthDisplayReason: 'mixed'
  }
}

function normalizeProtocolReturnVaultFilters(
  requestedVaultFilters?: TProtocolReturnVaultFilter[]
): TProtocolReturnVaultFilter[] | undefined {
  if (!requestedVaultFilters?.length) {
    return undefined
  }

  return requestedVaultFilters.map((vault) => ({
    chainId: Number(vault.chainId),
    vaultAddress: lowerCaseAddress(vault.vaultAddress)
  }))
}

function filterEventsByRequestedVaults(
  events: TRawPnlEvent[],
  requestedVaults?: TProtocolReturnVaultFilter[]
): TRawPnlEvent[] {
  if (!requestedVaults?.length) {
    return events
  }

  const requestedVaultKeys = new Set(
    requestedVaults.map((vault) => toVaultKey(vault.chainId, lowerCaseAddress(vault.vaultAddress)))
  )

  return events.filter((event) => requestedVaultKeys.has(toVaultKey(event.chainId, event.familyVaultAddress)))
}

function filterVaultIdentifiersByRequestedVaults(
  vaults: TProtocolReturnVaultFilter[],
  requestedVaults?: TProtocolReturnVaultFilter[]
): TProtocolReturnVaultFilter[] {
  if (!requestedVaults?.length) {
    return vaults
  }

  const requestedVaultKeys = new Set(
    requestedVaults.map((vault) => toVaultKey(vault.chainId, lowerCaseAddress(vault.vaultAddress)))
  )
  return vaults.filter((vault) => requestedVaultKeys.has(toVaultKey(vault.chainId, vault.vaultAddress)))
}
function tokenPriceMapKey(metadata: VaultMetadata): string {
  return `${getChainPrefix(metadata.chainId)}:${metadata.token.address.toLowerCase()}`
}

function getReceiptPriceBucketTimestamps(timestamp: number, currentTimestamp: number): number[] {
  const dayStart = Math.floor(timestamp / RECEIPT_PRICE_BUCKET_SECONDS) * RECEIPT_PRICE_BUCKET_SECONDS
  const nextDayStart = dayStart + RECEIPT_PRICE_BUCKET_SECONDS

  return [dayStart, ...(nextDayStart <= currentTimestamp ? [nextDayStart] : [])]
}

function isReceiptEvent(event: TRawPnlEvent, userAddress: string): boolean {
  return event.kind === 'deposit' || (event.kind === 'transfer' && event.receiver === userAddress)
}

function isExitEvent(event: TRawPnlEvent, userAddress: string): boolean {
  return (
    event.kind === 'withdrawal' ||
    (event.kind === 'transfer' && event.sender === userAddress && event.receiver !== userAddress)
  )
}

export function buildReceiptPriceRequests(args: {
  events: TRawPnlEvent[]
  metadata: Map<string, VaultMetadata>
  userAddress: string
  currentTimestamp: number
}): TSimpleReceiptPriceRequest[] {
  const userAddress = lowerCaseAddress(args.userAddress)
  return Array.from(
    args.events
      .filter((event) => isReceiptEvent(event, userAddress))
      .reduce<Map<string, { chainId: number; address: string; timestamps: Set<number> }>>((requests, event) => {
        const metadata = args.metadata.get(toVaultKey(event.chainId, event.familyVaultAddress))

        if (!metadata) {
          return requests
        }

        const tokenKey = tokenPriceMapKey(metadata)
        const request = requests.get(tokenKey) ?? {
          chainId: metadata.chainId,
          address: metadata.token.address,
          timestamps: new Set<number>()
        }

        getReceiptPriceBucketTimestamps(event.blockTimestamp, args.currentTimestamp).forEach((timestamp) => {
          request.timestamps.add(timestamp)
        })
        requests.set(tokenKey, request)
        return requests
      }, new Map())
      .values()
  ).map((request) => ({
    chainId: request.chainId,
    address: request.address,
    timestamps: Array.from(request.timestamps).sort((a, b) => a - b)
  }))
}

export function buildExitPriceRequests(args: {
  events: TRawPnlEvent[]
  metadata: Map<string, VaultMetadata>
  userAddress: string
}): TSimpleReceiptPriceRequest[] {
  const userAddress = lowerCaseAddress(args.userAddress)
  return Array.from(
    args.events
      .filter((event) => isExitEvent(event, userAddress))
      .reduce<Map<string, { chainId: number; address: string; timestamps: Set<number> }>>((requests, event) => {
        const metadata = args.metadata.get(toVaultKey(event.chainId, event.familyVaultAddress))

        if (!metadata) {
          return requests
        }

        const tokenKey = tokenPriceMapKey(metadata)
        const request = requests.get(tokenKey) ?? {
          chainId: metadata.chainId,
          address: metadata.token.address,
          timestamps: new Set<number>()
        }

        request.timestamps.add(
          Math.floor(event.blockTimestamp / RECEIPT_PRICE_BUCKET_SECONDS) * RECEIPT_PRICE_BUCKET_SECONDS
        )
        requests.set(tokenKey, request)
        return requests
      }, new Map())
      .values()
  ).map((request) => ({
    chainId: request.chainId,
    address: request.address,
    timestamps: Array.from(request.timestamps).sort((a, b) => a - b)
  }))
}

function mergePriceRequests(...requestGroups: TSimpleReceiptPriceRequest[][]): TSimpleReceiptPriceRequest[] {
  return Array.from(
    requestGroups
      .flat()
      .reduce<Map<string, { chainId: number; address: string; timestamps: Set<number> }>>((merged, request) => {
        const requestKey = `${getChainPrefix(request.chainId)}:${request.address.toLowerCase()}`
        const current = merged.get(requestKey) ?? {
          chainId: request.chainId,
          address: request.address,
          timestamps: new Set<number>()
        }
        request.timestamps.forEach((timestamp) => {
          current.timestamps.add(timestamp)
        })
        merged.set(requestKey, current)
        return merged
      }, new Map())
      .values()
  ).map((request) => ({
    chainId: request.chainId,
    address: request.address,
    timestamps: Array.from(request.timestamps).sort((a, b) => a - b)
  }))
}

function selectPriceDataForRequests(
  priceData: Map<string, Map<number, number>>,
  requests: TSimpleReceiptPriceRequest[],
  normalizeTimestamp = (timestamp: number) => timestamp
): Map<string, Map<number, number>> {
  return new Map(
    requests.map((request) => {
      const requestKey = `${getChainPrefix(request.chainId)}:${request.address.toLowerCase()}`
      const sourcePrices = priceData.get(requestKey)
      const selectedPrices = new Map(
        request.timestamps.flatMap((timestamp) => {
          const price = sourcePrices?.get(normalizeTimestamp(timestamp))
          return price === undefined ? [] : ([[timestamp, price]] as const)
        })
      )
      return [requestKey, selectedPrices] as const
    })
  )
}

function countReceiptPricePoints(requests: TSimpleReceiptPriceRequest[]): number {
  return requests.reduce((total, request) => total + request.timestamps.length, 0)
}

function countFetchedReceiptPricePoints(priceData: Map<string, Map<number, number>>): number {
  return Array.from(priceData.values()).reduce((total, prices) => total + prices.size, 0)
}

async function fetchReceiptPrices(
  requests: TSimpleReceiptPriceRequest[]
): Promise<TProtocolReturnPriceFetchResult<Map<string, Map<number, number>>>> {
  if (requests.length === 0) {
    return { priceData: new Map(), failedBatches: 0 }
  }

  try {
    const priceData = await fetchHistoricalPricesForTokenTimestamps(requests)
    const reportedFailedBatches = getHistoricalPriceFetchFailedBatches(priceData)
    return {
      priceData,
      failedBatches: Math.max(
        reportedFailedBatches,
        Number(countReceiptPricePoints(requests) > 0 && countFetchedReceiptPricePoints(priceData) === 0)
      )
    }
  } catch (error) {
    debugError('pnl-simple', 'receipt price fetch failed, continuing with missing receipt prices', error, {
      tokens: requests.length,
      pricePoints: countReceiptPricePoints(requests)
    })
    return { priceData: new Map(), failedBatches: 1 }
  }
}

async function fetchEthReceiptPrices(
  timestamps: number[]
): Promise<TProtocolReturnPriceFetchResult<Map<number, number>>> {
  if (timestamps.length === 0) {
    return { priceData: new Map(), failedBatches: 0 }
  }

  try {
    const priceData = await fetchHistoricalPricesForTokenTimestamps([
      { chainId: 1, address: ETHEREUM_WETH_ADDRESS, timestamps }
    ])
    const ethPriceData = priceData.get(ETHEREUM_WETH_PRICE_KEY) ?? new Map()
    return {
      priceData: ethPriceData,
      failedBatches: Math.max(getHistoricalPriceFetchFailedBatches(priceData), Number(ethPriceData.size === 0))
    }
  } catch (error) {
    debugError('pnl-simple', 'eth receipt price fetch failed, continuing with missing eth receipt price', error, {
      timestamps: timestamps.length
    })
    return { priceData: new Map(), failedBatches: 1 }
  }
}

function getReceiptPriceUsd(
  chainId: number,
  assetAddress: string | null,
  priceData: Map<string, Map<number, number>>,
  timestamp: number
): number {
  if (!assetAddress) {
    return 0
  }

  const priceMap = priceData.get(`${getChainPrefix(chainId)}:${assetAddress.toLowerCase()}`)
  return priceMap ? getPriceAtTimestamp(priceMap, timestamp) : 0
}

function getExitPriceUsd(
  chainId: number,
  assetAddress: string | null,
  priceData: Map<string, Map<number, number>>,
  timestamp: number
): number | null {
  if (!assetAddress) {
    return null
  }

  const priceMap = priceData.get(`${getChainPrefix(chainId)}:${assetAddress.toLowerCase()}`)
  const bucketTimestamp = Math.floor(timestamp / RECEIPT_PRICE_BUCKET_SECONDS) * RECEIPT_PRICE_BUCKET_SECONDS
  return (
    [priceMap?.get(timestamp), priceMap?.get(bucketTimestamp)].find(
      (price): price is number => price !== undefined && Number.isFinite(price) && price > 0
    ) ?? null
  )
}

function getReceiptPriceEth(ethPriceData: Map<number, number>, receiptPriceUsd: number, timestamp: number): number {
  if (receiptPriceUsd <= 0) {
    return 0
  }

  const ethPriceUsd = getPriceAtTimestamp(ethPriceData, timestamp)
  return ethPriceUsd > 0 ? receiptPriceUsd / ethPriceUsd : 0
}

function getEventPps(ppsMap: Map<number, number> | undefined, timestamp: number): number | null {
  return ppsMap ? getPPS(ppsMap, timestamp) : null
}

function isValidPps(pps: number | null): pps is number {
  return pps !== null && Number.isFinite(pps) && pps > 0
}

function convertUnderlyingToTerminalAsset(args: { directUnderlying: number; valuation: TNestedVaultValuation }): {
  underlying: number
  missingPps: boolean
} {
  if (args.valuation.missingMetadata) {
    return { underlying: 0, missingPps: false }
  }

  return isValidPps(args.valuation.underlyingToTerminalRate)
    ? {
        underlying: args.directUnderlying * args.valuation.underlyingToTerminalRate,
        missingPps: false
      }
    : { underlying: 0, missingPps: true }
}

function markLedgerValuationIssues(
  ledger: TProtocolReturnLedger,
  args: { missingMetadata: boolean; missingPps: boolean }
): TProtocolReturnLedger {
  return {
    ...ledger,
    missingMetadata: ledger.missingMetadata || args.missingMetadata,
    missingPps: ledger.missingPps || args.missingPps
  }
}

function isKnownStakingWrapperEvent(event: TRawPnlEvent): boolean {
  const stakingVaultAddress = getStakingVaultAddress(event.chainId, event.familyVaultAddress)
  return stakingVaultAddress !== null && lowerCaseAddress(event.vaultAddress) === stakingVaultAddress
}

function valueDepositOrWithdrawalEvent(
  event: Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>,
  args: {
    assetDecimals: number
    shareDecimals: number
    ppsMap: Map<number, number> | undefined
    useDailyPps: boolean
  }
): {
  underlying: number
  missingPps: boolean
} {
  if (!args.useDailyPps && !isKnownStakingWrapperEvent(event)) {
    return {
      underlying: formatAmount(event.assets, args.assetDecimals),
      missingPps: false
    }
  }

  const pps = getEventPps(args.ppsMap, event.blockTimestamp)
  if (!isValidPps(pps)) {
    return {
      underlying: formatAmount(event.assets, args.assetDecimals),
      missingPps: true
    }
  }

  return {
    underlying: formatAmount(event.shares, args.shareDecimals) * pps,
    missingPps: false
  }
}

function addReceipt(
  ledger: TProtocolReturnLedger,
  args: {
    shares: bigint
    baselineUnderlying: number
    receiptTimestamp: number
    receiptPriceUsd: number
    receiptPriceEth: number
    receiptKind: TProtocolReturnReceiptKind
    transactionHash: string
  }
): TProtocolReturnLedger {
  if (args.shares <= ZERO) {
    return ledger
  }

  return {
    ...ledger,
    lots: [
      ...ledger.lots,
      {
        shares: args.shares,
        baselineUnderlying: args.baselineUnderlying,
        receiptTimestamp: args.receiptTimestamp,
        receiptPriceUsd: args.receiptPriceUsd,
        receiptPriceEth: args.receiptPriceEth,
        receiptPriceMissing: args.receiptPriceUsd <= 0,
        receiptPriceEthMissing: args.receiptPriceEth <= 0,
        receiptKind: args.receiptKind,
        transactionHash: args.transactionHash
      }
    ],
    baselineUnderlying: ledger.baselineUnderlying + args.baselineUnderlying,
    receiptCount: ledger.receiptCount + 1,
    deposits: ledger.deposits + (args.receiptKind === 'deposit' ? 1 : 0),
    transfersIn: ledger.transfersIn + (args.receiptKind === 'transfer_in' ? 1 : 0),
    missingReceiptPrice: ledger.missingReceiptPrice || args.receiptPriceUsd <= 0,
    missingReceiptEthPrice: ledger.missingReceiptEthPrice || args.receiptPriceEth <= 0
  }
}

function getOutstandingBaselineUnderlying(lots: TProtocolReturnLot[]): number {
  return lots.reduce((total, lot) => total + lot.baselineUnderlying, 0)
}

function getOutstandingBaselineWeightUsd(lots: TProtocolReturnLot[]): number {
  return lots.reduce((total, lot) => total + lot.baselineUnderlying * lot.receiptPriceUsd, 0)
}

function accrueLedgerExposure(ledger: TProtocolReturnLedger, nextTimestamp: number): TProtocolReturnLedger {
  if (ledger.lastAccruedTimestamp === null) {
    return {
      ...ledger,
      lastAccruedTimestamp: nextTimestamp
    }
  }

  const elapsedSeconds = Math.max(0, nextTimestamp - ledger.lastAccruedTimestamp)
  if (elapsedSeconds === 0) {
    return ledger
  }

  return {
    ...ledger,
    baselineExposureUnderlyingSeconds:
      ledger.baselineExposureUnderlyingSeconds + getOutstandingBaselineUnderlying(ledger.lots) * elapsedSeconds,
    baselineExposureWeightUsdSeconds:
      ledger.baselineExposureWeightUsdSeconds + getOutstandingBaselineWeightUsd(ledger.lots) * elapsedSeconds,
    lastAccruedTimestamp: nextTimestamp
  }
}

function splitLot(lot: TProtocolReturnLot, shares: bigint): TProtocolReturnConsumedLot {
  return {
    shares,
    baselineUnderlying: scaleNumber(lot.baselineUnderlying, shares, lot.shares),
    receiptTimestamp: lot.receiptTimestamp,
    receiptPriceUsd: lot.receiptPriceUsd,
    receiptPriceEth: lot.receiptPriceEth,
    receiptPriceMissing: lot.receiptPriceMissing,
    receiptPriceEthMissing: lot.receiptPriceEthMissing
  }
}

function consumeLots(
  lots: TProtocolReturnLot[],
  shares: bigint
): {
  consumedLots: TProtocolReturnConsumedLot[]
  remainingLots: TProtocolReturnLot[]
  consumedShares: bigint
} {
  const consumed = lots.reduce<{
    sharesToConsume: bigint
    consumedLots: TProtocolReturnConsumedLot[]
    remainingLots: TProtocolReturnLot[]
    consumedShares: bigint
  }>(
    (state, lot) => {
      if (state.sharesToConsume <= ZERO) {
        state.remainingLots.push(lot)
        return state
      }

      if (lot.shares <= state.sharesToConsume) {
        state.sharesToConsume -= lot.shares
        state.consumedLots.push({
          shares: lot.shares,
          baselineUnderlying: lot.baselineUnderlying,
          receiptTimestamp: lot.receiptTimestamp,
          receiptPriceUsd: lot.receiptPriceUsd,
          receiptPriceEth: lot.receiptPriceEth,
          receiptPriceMissing: lot.receiptPriceMissing,
          receiptPriceEthMissing: lot.receiptPriceEthMissing
        })
        state.consumedShares += lot.shares
        return state
      }

      const remainingShares = lot.shares - state.sharesToConsume
      const consumedLot = splitLot(lot, state.sharesToConsume)
      const remainingLot: TProtocolReturnLot = {
        ...lot,
        shares: remainingShares,
        baselineUnderlying: scaleNumber(lot.baselineUnderlying, remainingShares, lot.shares)
      }

      state.sharesToConsume = ZERO
      state.consumedLots.push(consumedLot)
      state.remainingLots.push(remainingLot)
      state.consumedShares += consumedLot.shares
      return state
    },
    {
      sharesToConsume: shares,
      consumedLots: [],
      remainingLots: [],
      consumedShares: ZERO
    }
  )

  return {
    consumedLots: consumed.consumedLots,
    remainingLots: consumed.remainingLots,
    consumedShares: consumed.consumedShares
  }
}

function addExit(
  ledger: TProtocolReturnLedger,
  args: {
    shares: bigint
    exitUnderlying: number
    exitPriceUsd: number | null
    exitKind: TProtocolReturnExitKind
  }
): TProtocolReturnLedger {
  if (args.shares <= ZERO) {
    return ledger
  }

  const consumed = consumeLots(ledger.lots, args.shares)
  const matchedExitUnderlying = scaleNumber(args.exitUnderlying, consumed.consumedShares, args.shares)
  const consumedBaselineUnderlying = consumed.consumedLots.reduce((total, lot) => total + lot.baselineUnderlying, 0)
  const consumedBaselineWeightUsd = consumed.consumedLots.reduce(
    (total, lot) => total + lot.baselineUnderlying * lot.receiptPriceUsd,
    0
  )
  const consumedExitWeightUsd = consumed.consumedLots.reduce(
    (total, lot) =>
      total + scaleNumber(matchedExitUnderlying, lot.shares, consumed.consumedShares) * lot.receiptPriceUsd,
    0
  )
  const consumedExitWeightEth = consumed.consumedLots.reduce(
    (total, lot) =>
      total + scaleNumber(matchedExitUnderlying, lot.shares, consumed.consumedShares) * lot.receiptPriceEth,
    0
  )
  const unmatchedExitShares = args.shares - consumed.consumedShares
  const realizedGrowthUnderlying = matchedExitUnderlying - consumedBaselineUnderlying

  return {
    ...ledger,
    lots: consumed.remainingLots,
    realizedBaselineUnderlying: ledger.realizedBaselineUnderlying + consumedBaselineUnderlying,
    realizedGrowthUnderlying: ledger.realizedGrowthUnderlying + realizedGrowthUnderlying,
    realizedGrowthUsdAtExit:
      ledger.realizedGrowthUsdAtExit + (args.exitPriceUsd === null ? 0 : realizedGrowthUnderlying * args.exitPriceUsd),
    unpricedRealizedGrowthUnderlying:
      ledger.unpricedRealizedGrowthUnderlying + (args.exitPriceUsd === null ? realizedGrowthUnderlying : 0),
    missingExitPrice: ledger.missingExitPrice || (args.exitPriceUsd === null && consumed.consumedShares > ZERO),
    realizedBaselineWeightUsd: ledger.realizedBaselineWeightUsd + consumedBaselineWeightUsd,
    realizedGrowthWeightUsd: ledger.realizedGrowthWeightUsd + (consumedExitWeightUsd - consumedBaselineWeightUsd),
    realizedGrowthWeightEth:
      ledger.realizedGrowthWeightEth +
      (consumedExitWeightEth -
        consumed.consumedLots.reduce((total, lot) => total + lot.baselineUnderlying * lot.receiptPriceEth, 0)),
    unmatchedExitShares: ledger.unmatchedExitShares + unmatchedExitShares,
    unmatchedExitCount: ledger.unmatchedExitCount + (unmatchedExitShares > ZERO ? 1 : 0),
    exitCount: ledger.exitCount + 1,
    withdrawals: ledger.withdrawals + (args.exitKind === 'withdrawal' ? 1 : 0),
    transfersOut: ledger.transfersOut + (args.exitKind === 'transfer_out' ? 1 : 0),
    missingReceiptEthPrice:
      ledger.missingReceiptEthPrice || consumed.consumedLots.some((lot) => lot.receiptPriceEthMissing)
  }
}

function eventSortKey(event: TRawPnlEvent): string {
  return [
    String(event.blockTimestamp).padStart(12, '0'),
    String(event.blockNumber).padStart(12, '0'),
    String(event.logIndex).padStart(8, '0'),
    event.id
  ].join(':')
}

function sortEvents(events: TRawPnlEvent[]): TRawPnlEvent[] {
  return [...events].sort((a, b) => eventSortKey(a).localeCompare(eventSortKey(b)))
}

function processEvent(
  ledgers: Map<string, TProtocolReturnLedger>,
  event: TRawPnlEvent,
  args: {
    userAddress: string
    metadata: Map<string, VaultMetadata>
    ppsData: Map<string, Map<number, number>>
    priceData: Map<string, Map<number, number>>
    exitPriceData: Map<string, Map<number, number>>
    ethPriceData: Map<number, number>
    useDailyPpsForFlows?: boolean
    requirePriorPps?: boolean
  }
): Map<string, TProtocolReturnLedger> {
  const vaultKey = toVaultKey(event.chainId, event.familyVaultAddress)
  const metadata = args.metadata.get(vaultKey)
  const assetDecimals = metadata?.token.decimals ?? 18
  const shareDecimals = metadata?.decimals ?? 18
  const ppsMap = args.ppsData.get(vaultKey)
  const vaultValuation = resolveNestedVaultValuation({
    chainId: event.chainId,
    vaultAddress: event.familyVaultAddress,
    vaultMetadata: args.metadata,
    ppsData: args.ppsData,
    timestamp: event.blockTimestamp,
    requirePriorObservation: args.requirePriorPps
  })
  const currentLedger = accrueLedgerExposure(
    ledgers.get(vaultKey) ?? emptyLedger(event.chainId, event.familyVaultAddress),
    event.blockTimestamp
  )

  if (event.kind === 'deposit') {
    const receiptPriceUsd = getReceiptPriceUsd(
      event.chainId,
      vaultValuation.terminalAsset?.address ?? null,
      args.priceData,
      event.blockTimestamp
    )
    const receiptPriceEth = getReceiptPriceEth(args.ethPriceData, receiptPriceUsd, event.blockTimestamp)
    const directValuation = valueDepositOrWithdrawalEvent(event, {
      assetDecimals,
      shareDecimals,
      ppsMap,
      useDailyPps: args.useDailyPpsForFlows ?? false
    })
    const valuation = convertUnderlyingToTerminalAsset({
      directUnderlying: directValuation.underlying,
      valuation: vaultValuation
    })
    const missingPps = directValuation.missingPps || valuation.missingPps
    ledgers.set(
      vaultKey,
      addReceipt(
        markLedgerValuationIssues(currentLedger, {
          missingMetadata: vaultValuation.missingMetadata,
          missingPps
        }),
        {
          shares: event.shares,
          baselineUnderlying: valuation.underlying,
          receiptTimestamp: event.blockTimestamp,
          receiptPriceUsd,
          receiptPriceEth,
          receiptKind: 'deposit',
          transactionHash: event.transactionHash
        }
      )
    )
    return ledgers
  }

  if (event.kind === 'withdrawal') {
    const directValuation = valueDepositOrWithdrawalEvent(event, {
      assetDecimals,
      shareDecimals,
      ppsMap,
      useDailyPps: args.useDailyPpsForFlows ?? false
    })
    const valuation = convertUnderlyingToTerminalAsset({
      directUnderlying: directValuation.underlying,
      valuation: vaultValuation
    })
    const missingPps = directValuation.missingPps || valuation.missingPps
    if (vaultValuation.missingMetadata || missingPps) {
      ledgers.set(
        vaultKey,
        markLedgerValuationIssues(currentLedger, {
          missingMetadata: vaultValuation.missingMetadata,
          missingPps
        })
      )
      return ledgers
    }

    ledgers.set(
      vaultKey,
      addExit(currentLedger, {
        shares: event.shares,
        exitUnderlying: valuation.underlying,
        exitPriceUsd: getExitPriceUsd(
          event.chainId,
          vaultValuation.terminalAsset?.address ?? null,
          args.exitPriceData,
          event.blockTimestamp
        ),
        exitKind: 'withdrawal'
      })
    )
    return ledgers
  }

  if (event.sender === args.userAddress && event.receiver === args.userAddress) {
    ledgers.set(vaultKey, currentLedger)
    return ledgers
  }

  const currentPps = vaultValuation.pricePerShare
  const missingPps = !vaultValuation.missingMetadata && !isValidPps(currentPps)

  if (event.receiver === args.userAddress) {
    const receiptPriceUsd = getReceiptPriceUsd(
      event.chainId,
      vaultValuation.terminalAsset?.address ?? null,
      args.priceData,
      event.blockTimestamp
    )
    const receiptPriceEth = getReceiptPriceEth(args.ethPriceData, receiptPriceUsd, event.blockTimestamp)
    ledgers.set(
      vaultKey,
      addReceipt(
        markLedgerValuationIssues(currentLedger, {
          missingMetadata: vaultValuation.missingMetadata,
          missingPps
        }),
        {
          shares: event.shares,
          baselineUnderlying: isValidPps(currentPps) ? formatAmount(event.shares, shareDecimals) * currentPps : 0,
          receiptTimestamp: event.blockTimestamp,
          receiptPriceUsd,
          receiptPriceEth,
          receiptKind: 'transfer_in',
          transactionHash: event.transactionHash
        }
      )
    )
    return ledgers
  }

  if (event.sender === args.userAddress) {
    if (vaultValuation.missingMetadata || !isValidPps(currentPps)) {
      ledgers.set(
        vaultKey,
        markLedgerValuationIssues(currentLedger, {
          missingMetadata: vaultValuation.missingMetadata,
          missingPps: !vaultValuation.missingMetadata
        })
      )
      return ledgers
    }

    ledgers.set(
      vaultKey,
      addExit(currentLedger, {
        shares: event.shares,
        exitUnderlying: formatAmount(event.shares, shareDecimals) * currentPps,
        exitPriceUsd: getExitPriceUsd(
          event.chainId,
          vaultValuation.terminalAsset?.address ?? null,
          args.exitPriceData,
          event.blockTimestamp
        ),
        exitKind: 'transfer_out'
      })
    )
    return ledgers
  }

  ledgers.set(vaultKey, currentLedger)
  return ledgers
}

function groupEventsByTransaction(events: TRawPnlEvent[]): TRawPnlEvent[][] {
  return Array.from(
    sortEvents(events).reduce<Map<string, TRawPnlEvent[]>>((grouped, event) => {
      const transactionKey = `${event.chainId}:${event.transactionHash}`
      const bucket = grouped.get(transactionKey) ?? []
      bucket.push(event)
      grouped.set(transactionKey, bucket)
      return grouped
    }, new Map())
  ).map(([, txEvents]) => txEvents)
}

function groupTransactionEventsByFamily(txEvents: TRawPnlEvent[]): TRawPnlEvent[][] {
  return Array.from(
    txEvents.reduce<Map<string, TRawPnlEvent[]>>((grouped, event) => {
      const familyKey = toVaultKey(event.chainId, event.familyVaultAddress)
      const bucket = grouped.get(familyKey) ?? []
      bucket.push(event)
      grouped.set(familyKey, bucket)
      return grouped
    }, new Map())
  ).map(([, familyEvents]) => familyEvents)
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right
}

function scaleBigInt(value: bigint, numerator: bigint, denominator: bigint): bigint {
  if (value <= ZERO || numerator <= ZERO || denominator <= ZERO) {
    return ZERO
  }

  return (value * numerator) / denominator
}

function cloneEventWithShares(
  event: Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>,
  shares: bigint
): Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>
function cloneEventWithShares(
  event: Extract<TRawPnlEvent, { kind: 'transfer' }>,
  shares: bigint
): Extract<TRawPnlEvent, { kind: 'transfer' }>
function cloneEventWithShares(event: TRawPnlEvent, shares: bigint): TRawPnlEvent
function cloneEventWithShares(event: TRawPnlEvent, shares: bigint): TRawPnlEvent {
  if (event.kind === 'deposit' || event.kind === 'withdrawal') {
    return {
      ...event,
      shares,
      assets: scaleBigInt(event.assets, shares, event.shares)
    }
  }

  return {
    ...event,
    shares
  }
}

function cloneEventWithAdjustedAssets(
  event: Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>,
  assets: bigint,
  idSuffix: string
): TRawPnlEvent {
  return {
    ...event,
    id: `${event.id}:${idSuffix}`,
    assets
  }
}

function splitAssetValuedEvent(
  event: Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>,
  matchedShares: bigint,
  matchedAssets: bigint,
  idPrefix: string
): TRawPnlEvent[] {
  if (matchedShares <= ZERO || matchedAssets <= ZERO) {
    return [event]
  }

  if (matchedShares >= event.shares) {
    return [cloneEventWithAdjustedAssets(event, matchedAssets, `${idPrefix}-matched`)]
  }

  const remainderShares = event.shares - matchedShares
  return [
    {
      ...cloneEventWithShares(event, matchedShares),
      id: `${event.id}:${idPrefix}-matched`,
      assets: matchedAssets
    },
    {
      ...cloneEventWithShares(event, remainderShares),
      id: `${event.id}:${idPrefix}-remainder`
    }
  ]
}

function allocateAssetPoolAcrossEvents(
  events: Array<Extract<TRawPnlEvent, { kind: 'deposit' | 'withdrawal' }>>,
  totalMatchedShares: bigint,
  totalMatchedAssets: bigint,
  idPrefix: string
): TRawPnlEvent[] {
  if (events.length === 0 || totalMatchedShares <= ZERO || totalMatchedAssets <= ZERO) {
    return events
  }

  let remainingMatchedShares = totalMatchedShares
  let remainingMatchedAssets = totalMatchedAssets

  return events.flatMap((event, index) => {
    if (remainingMatchedShares <= ZERO || remainingMatchedAssets <= ZERO) {
      return [event]
    }

    const matchedShares = minBigInt(event.shares, remainingMatchedShares)
    if (matchedShares <= ZERO) {
      return [event]
    }

    const matchedAssets =
      index === events.length - 1 || matchedShares === remainingMatchedShares
        ? remainingMatchedAssets
        : scaleBigInt(remainingMatchedAssets, matchedShares, remainingMatchedShares)

    remainingMatchedShares -= matchedShares
    remainingMatchedAssets -= matchedAssets

    return splitAssetValuedEvent(event, matchedShares, matchedAssets, idPrefix)
  })
}

function splitTransferIntoWithdrawalEvents(
  event: Extract<TRawPnlEvent, { kind: 'transfer' }>,
  matchedShares: bigint,
  matchedAssets: bigint,
  idPrefix: string,
  userAddress: string
): TRawPnlEvent[] {
  if (matchedShares <= ZERO || matchedAssets <= ZERO) {
    return [event]
  }

  const matchedWithdrawal: Extract<TRawPnlEvent, { kind: 'withdrawal' }> = {
    kind: 'withdrawal',
    id: `${event.id}:${idPrefix}-matched`,
    chainId: event.chainId,
    vaultAddress: event.vaultAddress,
    familyVaultAddress: event.familyVaultAddress,
    isStakingVault: event.isStakingVault,
    blockNumber: event.blockNumber,
    blockTimestamp: event.blockTimestamp,
    logIndex: event.logIndex,
    transactionHash: event.transactionHash,
    transactionFrom: event.transactionFrom,
    owner: userAddress,
    shares: matchedShares,
    assets: matchedAssets,
    scopes: event.scopes
  }

  if (matchedShares >= event.shares) {
    return [matchedWithdrawal]
  }

  return [
    matchedWithdrawal,
    {
      ...cloneEventWithShares(event, event.shares - matchedShares),
      id: `${event.id}:${idPrefix}-remainder`
    }
  ]
}

function allocateWithdrawalPoolAcrossTransferEvents(
  events: Array<Extract<TRawPnlEvent, { kind: 'transfer' }>>,
  totalMatchedShares: bigint,
  totalMatchedAssets: bigint,
  idPrefix: string,
  userAddress: string
): TRawPnlEvent[] {
  if (events.length === 0 || totalMatchedShares <= ZERO || totalMatchedAssets <= ZERO) {
    return events
  }

  let remainingMatchedShares = totalMatchedShares
  let remainingMatchedAssets = totalMatchedAssets

  return events.flatMap((event, index) => {
    if (remainingMatchedShares <= ZERO || remainingMatchedAssets <= ZERO) {
      return [event]
    }

    const matchedShares = minBigInt(event.shares, remainingMatchedShares)
    if (matchedShares <= ZERO) {
      return [event]
    }

    const matchedAssets =
      index === events.length - 1 || matchedShares === remainingMatchedShares
        ? remainingMatchedAssets
        : scaleBigInt(remainingMatchedAssets, matchedShares, remainingMatchedShares)

    remainingMatchedShares -= matchedShares
    remainingMatchedAssets -= matchedAssets

    return splitTransferIntoWithdrawalEvents(event, matchedShares, matchedAssets, idPrefix, userAddress)
  })
}

function buildEffectiveSimpleFamilyEvents(txFamilyEvents: TRawPnlEvent[], userAddress: string): TRawPnlEvent[] {
  const firstEvent = txFamilyEvents[0]
  if (!firstEvent) {
    return []
  }

  const stakingVaultAddress = getStakingVaultAddress(firstEvent.chainId, firstEvent.familyVaultAddress)
  const normalizedUserAddress = lowerCaseAddress(userAddress)
  let addressEvents = sortEvents(txFamilyEvents.filter((event) => event.scopes.address))

  const addressScopedMintTransfers = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) === ZERO_ADDRESS &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const sameVaultDeposits = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'deposit' }> =>
      event.kind === 'deposit' &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const matchedDirectDepositShares = minBigInt(
    addressScopedMintTransfers.reduce((total, event) => total + event.shares, ZERO),
    sameVaultDeposits.reduce((total, event) => total + event.shares, ZERO)
  )

  addressEvents = stripMatchedShares(
    addressEvents,
    (event) =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) === ZERO_ADDRESS &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress),
    matchedDirectDepositShares
  )

  const addressScopedBurnTransfers = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === ZERO_ADDRESS &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const sameVaultWithdrawals = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const matchedDirectWithdrawalShares = minBigInt(
    addressScopedBurnTransfers.reduce((total, event) => total + event.shares, ZERO),
    sameVaultWithdrawals.reduce((total, event) => total + event.shares, ZERO)
  )

  addressEvents = stripMatchedShares(
    addressEvents,
    (event) =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === ZERO_ADDRESS &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress),
    matchedDirectWithdrawalShares
  )

  const addressScopedTransferIns = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) !== ZERO_ADDRESS &&
      lowerCaseAddress(event.sender) !== normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const addressScopedWithdrawals = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.owner) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  // Same-transaction reconciliation pairs receipts and withdrawals belonging to the same wallet.
  new Set(addressScopedTransferIns.map((event) => event.scopeOwner)).forEach((owner) => {
    const transfers = addressScopedTransferIns.filter((event) => event.scopeOwner === owner)
    const withdrawals = addressScopedWithdrawals.filter((event) => event.scopeOwner === owner)
    const matchedShares = minBigInt(
      transfers.reduce((total, event) => total + event.shares, ZERO),
      withdrawals.reduce((total, event) => total + event.shares, ZERO)
    )
    const transferIds = new Set(transfers.map((event) => event.id))
    const withdrawalIds = new Set(withdrawals.map((event) => event.id))
    addressEvents = stripMatchedShares(
      addressEvents,
      (event) => event.kind === 'transfer' && transferIds.has(event.id),
      matchedShares
    )
    addressEvents = stripMatchedShares(
      addressEvents,
      (event) => event.kind === 'withdrawal' && withdrawalIds.has(event.id),
      matchedShares
    )
  })

  const addressScopedTransferOuts = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) !== normalizedUserAddress
  )
  const txScopedUnderlyingWithdrawals = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      !event.isStakingVault &&
      !event.scopes.address &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const matchedIntermediaryExitShares = minBigInt(
    addressScopedTransferOuts.reduce((total, event) => total + event.shares, ZERO),
    txScopedUnderlyingWithdrawals.reduce((total, event) => total + event.shares, ZERO)
  )
  const matchedIntermediaryExitAssets = scaleBigInt(
    txScopedUnderlyingWithdrawals.reduce((total, event) => total + event.assets, ZERO),
    matchedIntermediaryExitShares,
    txScopedUnderlyingWithdrawals.reduce((total, event) => total + event.shares, ZERO)
  )

  if (matchedIntermediaryExitShares > ZERO && matchedIntermediaryExitAssets > ZERO) {
    const adjustedTransferOutIds = new Set(addressScopedTransferOuts.map((event) => event.id))
    const adjustedExits = allocateWithdrawalPoolAcrossTransferEvents(
      addressScopedTransferOuts,
      matchedIntermediaryExitShares,
      matchedIntermediaryExitAssets,
      'intermediary-exit',
      normalizedUserAddress
    )

    addressEvents = sortEvents([
      ...addressEvents.filter((event) => !adjustedTransferOutIds.has(event.id)),
      ...adjustedExits
    ])
  }

  if (!stakingVaultAddress) {
    return addressEvents
  }

  const addressScopedStakingMintTransfers = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      event.isStakingVault &&
      lowerCaseAddress(event.sender) === ZERO_ADDRESS &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress
  )
  const addressScopedStakingDepositReceipts = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'deposit' }> =>
      event.kind === 'deposit' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress &&
      lowerCaseAddress(event.owner) === normalizedUserAddress
  )
  const matchedStakingDepositMintShares = minBigInt(
    addressScopedStakingMintTransfers.reduce((total, event) => total + event.shares, ZERO),
    addressScopedStakingDepositReceipts.reduce((total, event) => total + event.shares, ZERO)
  )

  addressEvents = stripMatchedShares(
    addressEvents,
    (event) =>
      event.kind === 'transfer' &&
      event.isStakingVault &&
      lowerCaseAddress(event.sender) === ZERO_ADDRESS &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress,
    matchedStakingDepositMintShares
  )

  const addressScopedStakingBurnTransfers = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      event.isStakingVault &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === ZERO_ADDRESS &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress
  )
  const addressScopedStakingWithdrawalReceipts = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress &&
      lowerCaseAddress(event.owner) === normalizedUserAddress
  )
  const matchedStakingWithdrawalBurnShares = minBigInt(
    addressScopedStakingBurnTransfers.reduce((total, event) => total + event.shares, ZERO),
    addressScopedStakingWithdrawalReceipts.reduce((total, event) => total + event.shares, ZERO)
  )

  addressEvents = stripMatchedShares(
    addressEvents,
    (event) =>
      event.kind === 'transfer' &&
      event.isStakingVault &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === ZERO_ADDRESS &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress,
    matchedStakingWithdrawalBurnShares
  )

  const underlyingDeposits = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'deposit' }> =>
      event.kind === 'deposit' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const underlyingWithdrawals = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress)
  )
  const underlyingTransfersToStaking = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress) &&
      lowerCaseAddress(event.receiver) === stakingVaultAddress
  )
  const underlyingTransfersFromStaking = txFamilyEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'transfer' }> =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === lowerCaseAddress(firstEvent.familyVaultAddress) &&
      lowerCaseAddress(event.sender) === stakingVaultAddress
  )
  const addressScopedStakingDeposits = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'deposit' }> =>
      event.kind === 'deposit' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress &&
      lowerCaseAddress(event.owner) === normalizedUserAddress
  )
  const addressScopedStakingWithdrawals = addressEvents.filter(
    (event): event is Extract<TRawPnlEvent, { kind: 'withdrawal' }> =>
      event.kind === 'withdrawal' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress &&
      lowerCaseAddress(event.owner) === normalizedUserAddress
  )

  const matchedStakeShares = minBigInt(
    addressScopedStakingDeposits.reduce((total, event) => total + event.shares, ZERO),
    minBigInt(
      underlyingTransfersToStaking.reduce((total, event) => total + event.shares, ZERO),
      underlyingDeposits.reduce((total, event) => total + event.shares, ZERO)
    )
  )
  const matchedStakeAssets = scaleBigInt(
    underlyingDeposits.reduce((total, event) => total + event.assets, ZERO),
    matchedStakeShares,
    underlyingDeposits.reduce((total, event) => total + event.shares, ZERO)
  )

  if (matchedStakeShares > ZERO && matchedStakeAssets > ZERO) {
    const adjustedDepositIds = new Set(addressScopedStakingDeposits.map((event) => event.id))
    const adjustedDeposits = allocateAssetPoolAcrossEvents(
      addressScopedStakingDeposits,
      matchedStakeShares,
      matchedStakeAssets,
      'stake-basis'
    )

    addressEvents = sortEvents([
      ...addressEvents.filter((event) => !adjustedDepositIds.has(event.id)),
      ...adjustedDeposits
    ])
  }

  const matchedUnstakeShares = minBigInt(
    addressScopedStakingWithdrawals.reduce((total, event) => total + event.shares, ZERO),
    minBigInt(
      underlyingTransfersFromStaking.reduce((total, event) => total + event.shares, ZERO),
      underlyingWithdrawals.reduce((total, event) => total + event.shares, ZERO)
    )
  )
  const matchedUnstakeAssets = scaleBigInt(
    underlyingWithdrawals.reduce((total, event) => total + event.assets, ZERO),
    matchedUnstakeShares,
    underlyingWithdrawals.reduce((total, event) => total + event.shares, ZERO)
  )

  if (matchedUnstakeShares > ZERO && matchedUnstakeAssets > ZERO) {
    const adjustedWithdrawalIds = new Set(addressScopedStakingWithdrawals.map((event) => event.id))
    const adjustedWithdrawals = allocateAssetPoolAcrossEvents(
      addressScopedStakingWithdrawals,
      matchedUnstakeShares,
      matchedUnstakeAssets,
      'unstake-proceeds'
    )

    addressEvents = sortEvents([
      ...addressEvents.filter((event) => !adjustedWithdrawalIds.has(event.id)),
      ...adjustedWithdrawals
    ])
  }

  return addressEvents
}

function buildEffectiveSimpleEvents(events: TRawPnlEvent[], userAddress: string): TRawPnlEvent[] {
  return groupEventsByTransaction(events).flatMap((txEvents) =>
    groupTransactionEventsByFamily(txEvents).flatMap((txFamilyEvents) =>
      buildEffectiveSimpleFamilyEvents(txFamilyEvents, userAddress)
    )
  )
}

function stripMatchedShares(
  events: TRawPnlEvent[],
  matcher: (event: TRawPnlEvent) => boolean,
  sharesToStrip: bigint
): TRawPnlEvent[] {
  if (sharesToStrip <= ZERO) {
    return events
  }

  let remainingSharesToStrip = sharesToStrip

  return events.flatMap((event) => {
    if (!matcher(event) || remainingSharesToStrip <= ZERO) {
      return [event]
    }

    const strippedShares = minBigInt(event.shares, remainingSharesToStrip)
    remainingSharesToStrip -= strippedShares

    if (strippedShares === event.shares) {
      return []
    }

    return [cloneEventWithShares(event, event.shares - strippedShares)]
  })
}

function normalizeStakingWrapperEvents(txFamilyEvents: TRawPnlEvent[], userAddress: string): TRawPnlEvent[] {
  const firstEvent = txFamilyEvents[0]
  if (!firstEvent) {
    return txFamilyEvents
  }

  const familyVaultAddress = lowerCaseAddress(firstEvent.familyVaultAddress)
  const stakingVaultAddress = getStakingVaultAddress(firstEvent.chainId, firstEvent.familyVaultAddress)
  if (!stakingVaultAddress) {
    return txFamilyEvents
  }

  const normalizedUserAddress = lowerCaseAddress(userAddress)
  let remainingEvents = [...txFamilyEvents]

  const unstakeWithdrawalShares = remainingEvents.reduce(
    (total, event) =>
      event.kind === 'withdrawal' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress
        ? total + event.shares
        : total,
    ZERO
  )
  const unstakeTransferInShares = remainingEvents.reduce(
    (total, event) =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === familyVaultAddress &&
      lowerCaseAddress(event.sender) === stakingVaultAddress &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress
        ? total + event.shares
        : total,
    ZERO
  )
  const matchedUnstakeShares = minBigInt(unstakeWithdrawalShares, unstakeTransferInShares)

  remainingEvents = stripMatchedShares(
    remainingEvents,
    (event) =>
      event.kind === 'withdrawal' &&
      event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === stakingVaultAddress,
    matchedUnstakeShares
  )
  remainingEvents = stripMatchedShares(
    remainingEvents,
    (event) =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === familyVaultAddress &&
      lowerCaseAddress(event.sender) === stakingVaultAddress &&
      lowerCaseAddress(event.receiver) === normalizedUserAddress,
    matchedUnstakeShares
  )

  const stakeTransferOutShares = remainingEvents.reduce(
    (total, event) =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === familyVaultAddress &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === stakingVaultAddress
        ? total + event.shares
        : total,
    ZERO
  )
  const stakeDepositShares = remainingEvents.reduce(
    (total, event) =>
      event.kind === 'deposit' && event.isStakingVault && lowerCaseAddress(event.vaultAddress) === stakingVaultAddress
        ? total + event.shares
        : total,
    ZERO
  )
  const matchedStakeShares = minBigInt(stakeTransferOutShares, stakeDepositShares)

  remainingEvents = stripMatchedShares(
    remainingEvents,
    (event) =>
      event.kind === 'transfer' &&
      !event.isStakingVault &&
      lowerCaseAddress(event.vaultAddress) === familyVaultAddress &&
      lowerCaseAddress(event.sender) === normalizedUserAddress &&
      lowerCaseAddress(event.receiver) === stakingVaultAddress,
    matchedStakeShares
  )
  remainingEvents = stripMatchedShares(
    remainingEvents,
    (event) =>
      event.kind === 'deposit' && event.isStakingVault && lowerCaseAddress(event.vaultAddress) === stakingVaultAddress,
    matchedStakeShares
  )

  return remainingEvents
}

function getProtocolReturnTimestamps(
  events: TRawPnlEvent[],
  timeframe: '1y' | 'all',
  latestSettledDayTimestamp: number
): number[] {
  if (timeframe === '1y') {
    return generateDailyTimestamps(holdingsConfig.historyDays, 0, latestSettledDayTimestamp * 1000).map(
      toSettledDayTimestamp
    )
  }

  if (events.length === 0) return []
  return generateDailyTimestampsFromRange(holdingsConfig.historyStartTimestamp, latestSettledDayTimestamp).map(
    toSettledDayTimestamp
  )
}

type TProtocolReturnHistoryTailPlan = {
  cachedPoints: HoldingsPnLSimpleHistoryPoint[]
  calculationTimestamps: number[]
  growthIndexSeed: { timestamp: number; growthIndex: number | null }
}

function normalizeCachedGrowthIndexesForWindow(
  points: HoldingsPnLSimpleHistoryPoint[],
  timeframe: '1y' | 'all'
): HoldingsPnLSimpleHistoryPoint[] | null {
  if (timeframe === 'all') {
    return points
  }

  const baseGrowthIndex = points.find((point) => point.growthIndex !== null)?.growthIndex ?? null
  if (baseGrowthIndex === null) {
    return points
  }
  if (baseGrowthIndex === 0 || !Number.isFinite(baseGrowthIndex)) {
    return null
  }

  return points.map((point) => ({
    ...point,
    growthIndex: point.growthIndex === null ? null : (point.growthIndex / baseGrowthIndex) * 100
  }))
}

function areHistoryPointNumbersEqual(left: number | null | undefined, right: number | null | undefined): boolean {
  if (left === null || left === undefined || right === null || right === undefined) {
    return left === right
  }

  return Math.abs(left - right) <= Math.max(1, Math.abs(left), Math.abs(right)) * 1e-10
}

function isProtocolReturnHistoryOverlapEqual(
  cached: HoldingsPnLSimpleHistoryPoint,
  current: HoldingsPnLSimpleHistoryPoint
): boolean {
  const numericFields = [
    'growthWeightUsd',
    'growthWeightEth',
    'protocolReturnPct',
    'annualizedProtocolReturnPct',
    'growthIndex',
    'currentUnderlying',
    'growthUnderlying',
    'sharesFormatted',
    'pricePerShare'
  ] as const

  return (
    cached.date === current.date &&
    cached.timestamp === current.timestamp &&
    numericFields.every((field) => areHistoryPointNumbersEqual(cached[field], current[field]))
  )
}

function haveSameProtocolReturnVaults(
  cached: HoldingsProtocolReturnPortfolioResponse,
  current: HoldingsPnLSimpleVault[]
): boolean {
  const cachedKeys = cached.growth.vaults.map((vault) => toVaultKey(vault.chainId, vault.vaultAddress)).toSorted()
  const currentKeys = current.map((vault) => toVaultKey(vault.chainId, vault.vaultAddress)).toSorted()
  return cachedKeys.length === currentKeys.length && cachedKeys.every((key, index) => key === currentKeys[index])
}

function getProtocolReturnHistoryTailPlan(args: {
  cached: CachedProtocolReturnHistory<HoldingsProtocolReturnPortfolioResponse> | null
  userAddress: string
  timeframe: '1y' | 'all'
  timestamps: number[]
}): TProtocolReturnHistoryTailPlan | null {
  const protocolReturn = args.cached?.response.protocolReturn

  if (
    !args.cached ||
    !protocolReturn ||
    Object.values(protocolReturn.summary.growthIsPartial ?? {}).some(Boolean) ||
    protocolReturn.address !== lowerCaseAddress(args.userAddress) ||
    protocolReturn.timeframe !== args.timeframe
  ) {
    return null
  }

  const allCachedTimestamps = protocolReturn.dataPoints.map((point) => point.timestamp)
  const cachedPointByTimestamp = new Map(protocolReturn.dataPoints.map((point) => [point.timestamp, point]))
  const latestCachedTimestamp = Math.max(...allCachedTimestamps)
  const latestCachedPoint = cachedPointByTimestamp.get(latestCachedTimestamp)
  const prefixTimestamps = args.timestamps.filter((timestamp) => timestamp <= latestCachedTimestamp)
  const missingTimestamps = args.timestamps.filter((timestamp) => timestamp > latestCachedTimestamp)
  const hasValidCoverage =
    allCachedTimestamps.length > 0 &&
    allCachedTimestamps.length === new Set(allCachedTimestamps).size &&
    prefixTimestamps.every((timestamp) => cachedPointByTimestamp.has(timestamp)) &&
    missingTimestamps.length > 0 &&
    latestCachedPoint !== undefined &&
    timestampToDateString(latestCachedTimestamp) === args.cached.settledDate

  if (!hasValidCoverage) {
    return null
  }

  const cachedPoints = normalizeCachedGrowthIndexesForWindow(
    prefixTimestamps.map((timestamp) => cachedPointByTimestamp.get(timestamp)!),
    args.timeframe
  )
  const latestNormalizedPoint = cachedPoints?.[cachedPoints.length - 1]
  if (!cachedPoints || !latestNormalizedPoint) {
    return null
  }

  return {
    cachedPoints,
    calculationTimestamps: [latestCachedTimestamp, ...missingTimestamps],
    growthIndexSeed: {
      timestamp: latestCachedTimestamp,
      growthIndex: latestNormalizedPoint.growthIndex
    }
  }
}

function getProtocolReturnHistoryCacheIdentity(args: {
  userAddress: string
  timeframe: '1y' | 'all'
  requestedVaults?: TProtocolReturnVaultFilter[]
}): ProtocolReturnHistoryCacheIdentity {
  return {
    userAddress: args.userAddress,
    timeframe: args.timeframe,
    vaultScope: args.requestedVaults?.map((vault) => ({
      address: vault.vaultAddress,
      chainId: vault.chainId
    }))
  }
}

function buildTransactionHashesByChain(events: TRawPnlEvent[]): Map<number, string[]> {
  const groupedHashes = events.reduce<Map<number, Set<string>>>((grouped, event) => {
    const transactionHash = lowerCaseAddress(event.transactionHash)
    const hashes = grouped.get(event.chainId) ?? new Set<string>()
    hashes.add(transactionHash)
    grouped.set(event.chainId, hashes)
    return grouped
  }, new Map())

  return new Map(Array.from(groupedHashes, ([chainId, hashes]) => [chainId, Array.from(hashes)]))
}

async function enrichSimpleHistoryRawEvents(args: {
  events: TRawPnlEvent[]
  maxTimestamp: number
}): Promise<TRawPnlEvent[]> {
  if (args.events.length === 0) {
    return args.events
  }

  const transactionHashesByChain = buildTransactionHashesByChain(args.events)
  const requestedTransactions = Array.from(transactionHashesByChain.values()).reduce(
    (total, transactionHashes) => total + transactionHashes.length,
    0
  )

  if (requestedTransactions === 0) {
    return args.events
  }

  const allowedFamilyKeys = new Set(args.events.map((event) => toVaultKey(event.chainId, event.familyVaultAddress)))
  const transactionEvents = await fetchActivityEventsByTransactionHashes(transactionHashesByChain, args.maxTimestamp)
  const enrichedEvents = mergeAddressScopedRawPnlEventsWithTransactionActivity(
    args.events,
    transactionEvents,
    allowedFamilyKeys
  )

  debugLog('protocol-return-history', 'enriched protocol return raw events with same-family tx context', {
    addressEvents: args.events.length,
    enrichedEvents: enrichedEvents.length,
    requestedTransactions,
    txDeposits: transactionEvents.deposits.length,
    txWithdrawals: transactionEvents.withdrawals.length,
    txTransfers: transactionEvents.transfers.length
  })

  return enrichedEvents
}

export function buildProtocolReturnLedgers(args: {
  events: TRawPnlEvent[]
  userAddress: string
  metadata: Map<string, VaultMetadata>
  ppsData: Map<string, Map<number, number>>
  priceData: Map<string, Map<number, number>>
  exitPriceData?: Map<string, Map<number, number>>
  ethPriceData?: Map<number, number>
  currentTimestamp?: number
  openingLedgers?: Map<string, TProtocolReturnLedger>
  requirePriorPps?: boolean
}): Map<string, TProtocolReturnLedger> {
  const userAddress = lowerCaseAddress(args.userAddress)
  const effectiveEvents = buildEffectiveSimpleEvents(args.events, userAddress).filter(
    (event) => args.currentTimestamp === undefined || event.blockTimestamp <= args.currentTimestamp
  )
  const ledgers = groupEventsByTransaction(effectiveEvents).reduce((nextLedgers, txEvents) => {
    groupTransactionEventsByFamily(txEvents).forEach((txFamilyEvents) => {
      normalizeStakingWrapperEvents(txFamilyEvents, userAddress).forEach((event) => {
        processEvent(nextLedgers, event, {
          userAddress,
          metadata: args.metadata,
          ppsData: args.ppsData,
          priceData: args.priceData,
          exitPriceData: args.exitPriceData ?? args.priceData,
          ethPriceData: args.ethPriceData ?? new Map(),
          requirePriorPps: args.requirePriorPps
        })
      })
    })
    return nextLedgers
  }, args.openingLedgers ?? new Map<string, TProtocolReturnLedger>())

  const finalTimestamp =
    args.currentTimestamp ??
    sortEvents(effectiveEvents).reduce((maxTimestamp, event) => Math.max(maxTimestamp, event.blockTimestamp), 0)

  return Array.from(ledgers.entries()).reduce<Map<string, TProtocolReturnLedger>>((finalLedgers, [key, ledger]) => {
    finalLedgers.set(key, accrueLedgerExposure(ledger, finalTimestamp))
    return finalLedgers
  }, new Map())
}

function ledgerIssues(args: {
  ledger: TProtocolReturnLedger
  metadata: VaultMetadata | undefined
  missingMetadata: boolean
  currentPps: number | null
}): TProtocolReturnIssue[] {
  const hasOpenPosition = args.ledger.lots.some((lot) => lot.shares > ZERO)
  return [
    ...(args.ledger.missingMetadata || (hasOpenPosition && (!args.metadata || args.missingMetadata))
      ? (['missing_metadata'] as const)
      : []),
    ...(args.ledger.missingPps || (hasOpenPosition && !args.missingMetadata && args.currentPps === null)
      ? (['missing_pps'] as const)
      : []),
    ...(args.ledger.missingReceiptPrice ? (['missing_receipt_price'] as const) : []),
    ...(args.ledger.missingExitPrice ? (['missing_exit_price'] as const) : []),
    ...(args.ledger.unmatchedExitShares > ZERO ? (['unmatched_exit'] as const) : [])
  ]
}

function vaultStatus(issues: TProtocolReturnIssue[]): THoldingsPnLSimpleStatus {
  if (issues.includes('missing_metadata')) {
    return 'missing_metadata'
  }

  if (issues.includes('missing_pps')) {
    return 'missing_pps'
  }

  if (issues.includes('missing_receipt_price')) {
    return 'missing_receipt_price'
  }

  return issues.includes('unmatched_exit') ? 'partial' : 'ok'
}

function sumAvailable(values: Array<number | null>): number | null {
  const availableValues = values.filter((value): value is number => value !== null)
  return availableValues.length > 0 ? availableValues.reduce((total, value) => total + value, 0) : null
}

function buildOpenBaselineCompositionUsd(args: {
  ledgers: Map<string, TProtocolReturnLedger>
  metadata: Map<string, VaultMetadata>
}): {
  stable: number
  ethFamily: number
  other: number
} {
  return Array.from(args.ledgers.values()).reduce(
    (composition, ledger) => {
      const metadata = args.metadata.get(toVaultKey(ledger.chainId, ledger.vaultAddress))
      const bucket = classifyOpenBaselineBucket(metadata)
      const openBaselineWeightUsd = getOutstandingBaselineWeightUsd(ledger.lots)

      if (bucket === 'stable') {
        composition.stable += openBaselineWeightUsd
        return composition
      }

      if (bucket === 'ethFamily') {
        composition.ethFamily += openBaselineWeightUsd
        return composition
      }

      composition.other += openBaselineWeightUsd
      return composition
    },
    {
      stable: 0,
      ethFamily: 0,
      other: 0
    }
  )
}

export function materializeProtocolReturnVaults(args: {
  ledgers: Map<string, TProtocolReturnLedger>
  metadata: Map<string, VaultMetadata>
  ppsData: Map<string, Map<number, number>>
  currentTimestamp: number
  requirePriorPps?: boolean
}): HoldingsPnLSimpleVault[] {
  return Array.from(args.ledgers.values()).map((ledger) => {
    const vaultKey = toVaultKey(ledger.chainId, ledger.vaultAddress)
    const metadata = args.metadata.get(vaultKey)
    const shareDecimals = metadata?.decimals ?? 18
    const valuation = resolveNestedVaultValuation({
      chainId: ledger.chainId,
      vaultAddress: ledger.vaultAddress,
      vaultMetadata: args.metadata,
      ppsData: args.ppsData,
      timestamp: args.currentTimestamp,
      requirePriorObservation: args.requirePriorPps
    })
    const currentPps = valuation.pricePerShare
    const terminalAsset = valuation.terminalAsset
    const currentShares = ledger.lots.reduce((total, lot) => total + lot.shares, ZERO)
    const sharesFormatted = formatAmount(currentShares, shareDecimals)
    const currentUnderlying = currentShares === ZERO ? 0 : currentPps === null ? null : sharesFormatted * currentPps
    const issues = ledgerIssues({ ledger, metadata, missingMetadata: valuation.missingMetadata, currentPps })
    const underlyingComplete = !issues.some((issue) =>
      ['missing_metadata', 'missing_pps', 'unmatched_exit'].includes(issue)
    )
    const unrealizedBaselineUnderlying = ledger.lots.reduce((total, lot) => total + lot.baselineUnderlying, 0)
    const unrealizedBaselineWeightUsd = ledger.lots.reduce(
      (total, lot) => total + lot.baselineUnderlying * lot.receiptPriceUsd,
      0
    )
    const unrealizedGrowthUnderlying =
      underlyingComplete && currentUnderlying !== null ? currentUnderlying - unrealizedBaselineUnderlying : null
    const unrealizedGrowthWeight = (priceKey: 'receiptPriceUsd' | 'receiptPriceEth'): number | null =>
      unrealizedGrowthUnderlying === null || currentUnderlying === null
        ? null
        : ledger.lots.reduce(
            (total, lot) =>
              total +
              (scaleNumber(currentUnderlying, lot.shares, currentShares) - lot.baselineUnderlying) * lot[priceKey],
            0
          )
    const unrealizedGrowthWeightUsd = ledger.missingReceiptPrice ? null : unrealizedGrowthWeight('receiptPriceUsd')
    const unrealizedGrowthWeightEth = ledger.missingReceiptEthPrice ? null : unrealizedGrowthWeight('receiptPriceEth')
    const baselineExposureUnderlyingYears = ledger.baselineExposureUnderlyingSeconds / SECONDS_PER_YEAR
    const baselineExposureWeightUsdYears = ledger.baselineExposureWeightUsdSeconds / SECONDS_PER_YEAR
    const baselineWeightUsd = ledger.realizedBaselineWeightUsd + unrealizedBaselineWeightUsd
    const growthWeightUsd =
      unrealizedGrowthWeightUsd === null ? null : ledger.realizedGrowthWeightUsd + unrealizedGrowthWeightUsd
    const status = vaultStatus(issues)

    return {
      chainId: ledger.chainId,
      vaultAddress: ledger.vaultAddress,
      status,
      issues,
      shares: currentShares.toString(),
      sharesFormatted,
      pricePerShare: currentPps ?? 0,
      currentUnderlying,
      baselineUnderlying: ledger.realizedBaselineUnderlying + unrealizedBaselineUnderlying,
      baselineExposureUnderlyingYears,
      baselineExposureWeightUsdYears,
      realizedBaselineUnderlying: ledger.realizedBaselineUnderlying,
      unrealizedBaselineUnderlying,
      realizedGrowthUnderlying: ledger.realizedGrowthUnderlying,
      unrealizedGrowthUnderlying,
      realizedGrowthUsdAtExit: ledger.realizedGrowthUsdAtExit,
      unpricedRealizedGrowthUnderlying: ledger.unpricedRealizedGrowthUnderlying,
      growthUnderlying:
        unrealizedGrowthUnderlying === null ? null : ledger.realizedGrowthUnderlying + unrealizedGrowthUnderlying,
      baselineWeightUsd,
      growthWeightUsd,
      growthWeightEth:
        unrealizedGrowthWeightEth === null ? null : ledger.realizedGrowthWeightEth + unrealizedGrowthWeightEth,
      realizedGrowthWeightUsd: ledger.realizedGrowthWeightUsd,
      unrealizedGrowthWeightUsd,
      protocolReturnPct: protocolReturnPct(growthWeightUsd, baselineWeightUsd),
      annualizedProtocolReturnPct: annualizedProtocolReturnPct(growthWeightUsd, baselineExposureWeightUsdYears),
      receiptCount: ledger.receiptCount,
      exitCount: ledger.exitCount,
      deposits: ledger.deposits,
      withdrawals: ledger.withdrawals,
      transfersIn: ledger.transfersIn,
      transfersOut: ledger.transfersOut,
      unmatchedExitShares: ledger.unmatchedExitShares.toString(),
      unmatchedExitSharesFormatted: formatAmount(ledger.unmatchedExitShares, shareDecimals),
      metadata: {
        symbol: terminalAsset?.symbol ?? null,
        decimals: metadata?.decimals ?? 18,
        assetDecimals: terminalAsset?.decimals ?? 18,
        tokenAddress: terminalAsset?.address ?? null
      }
    }
  })
}

function buildAssetPricesUsd(
  metadata: Map<string, VaultMetadata>,
  priceData: Map<string, Map<number, number>>,
  timestamp: number
): Map<string, number | null> {
  return new Map(
    Array.from(metadata.entries()).map(([vaultKey, vaultMetadata]) => {
      const asset = resolveNestedVaultTerminalAsset({
        chainId: vaultMetadata.chainId,
        vaultAddress: vaultMetadata.address,
        vaultMetadata: metadata
      })
      const price = asset
        ? priceData.get(`${getChainPrefix(vaultMetadata.chainId)}:${asset.address.toLowerCase()}`)?.get(timestamp)
        : undefined
      return [vaultKey, price !== undefined && Number.isFinite(price) && price > 0 ? price : null]
    })
  )
}

function getGrowthUsd(vault: HoldingsPnLSimpleVault, latestAssetPriceUsd: number | null): number | null {
  if (vault.unrealizedGrowthUnderlying === null) {
    return null
  }
  const growthToValue = vault.unrealizedGrowthUnderlying + vault.unpricedRealizedGrowthUnderlying
  if (growthToValue !== 0 && latestAssetPriceUsd === null) {
    return null
  }
  return vault.realizedGrowthUsdAtExit + growthToValue * (latestAssetPriceUsd ?? 0)
}

function annualVaultEarningsUsd(vault: HoldingsPnLSimpleVault, shares: bigint, price: number | null): number | null {
  // Closed lots keep their exit-day USD value. A missing exit price leaves cumulative earnings unknown.
  if (vault.shares !== shares.toString() || vault.issues.includes('missing_exit_price')) return null
  const usd = getGrowthUsd(vault, price)
  return usd !== null && Number.isFinite(usd) ? usd : null
}

export async function getAnnualVaultEarnings(args: {
  userAddress: string
  events: TRawPnlEvent[]
  bundleMembers?: ReadonlySet<string>
  metadata: Map<string, VaultMetadata>
  ppsData: Map<string, Map<number, number>>
  positions: Array<{ chainId: number; address: string; openingShares: bigint; closingShares: bigint }>
  index: TPositionTimelineIndex
  timestamps: number[]
  start: number
  end: number
  frozenPrices?: Map<string, Map<number, number>>
}) {
  const { frozenPrices } = args
  // The frozen archive already contains transaction context and UTC closing prices.
  const readPrices = (requests: TSimpleReceiptPriceRequest[]) =>
    frozenPrices
      ? selectPriceDataForRequests(frozenPrices, requests, normalizeToUtcDayEnd)
      : fetchReceiptPrices(requests).then(({ priceData }) => priceData)
  const raw = frozenPrices
    ? args.events
    : await enrichSimpleHistoryRawEvents({ events: args.events, maxTimestamp: args.end })
  const projected = args.bundleMembers ? projectBundleGrowthEvents(raw, args.bundleMembers, args.userAddress) : raw
  const events = projected.filter(({ blockTimestamp }) => blockTimestamp >= args.start && blockTimestamp <= args.end)
  const exitRequests = expandNestedVaultAssetPriceRequests(
    buildExitPriceRequests({ events, metadata: args.metadata, userAddress: args.userAddress }),
    args.metadata
  )
  const closingRequests = args.positions.flatMap(({ chainId, address, closingShares }) => {
    if (closingShares === 0n) return []
    const asset = resolveNestedVaultTerminalAsset({ chainId, vaultAddress: address, vaultMetadata: args.metadata })
    return asset ? [{ chainId, address: asset.address, timestamps: [args.end] }] : []
  })
  const priceData = await readPrices(mergePriceRequests(exitRequests, closingRequests))
  const exitPriceData = deriveNestedVaultAssetPriceData({
    priceData: selectPriceDataForRequests(priceData, exitRequests),
    priceRequests: exitRequests,
    vaultMetadata: args.metadata,
    ppsData: args.ppsData,
    underlyingPriceLookup: 'exact'
  })
  const openingLedgers = new Map(
    args.positions
      .filter(({ openingShares }) => openingShares > 0n)
      .map(({ chainId, address, openingShares }) => {
        const key = toVaultKey(chainId, address)
        const valuation = resolveNestedVaultValuation({
          chainId,
          vaultAddress: address,
          vaultMetadata: args.metadata,
          ppsData: args.ppsData,
          timestamp: args.start - 1,
          requirePriorObservation: true
        })
        const openingPps = valuation.pricePerShare
        const ledger = addReceipt(
          {
            ...emptyLedger(chainId, address),
            missingMetadata: valuation.missingMetadata,
            missingPps: openingPps === null
          },
          {
            shares: openingShares,
            baselineUnderlying: formatAmount(openingShares, args.metadata.get(key)?.decimals ?? 18) * (openingPps ?? 0),
            receiptTimestamp: args.start - 1,
            receiptPriceUsd: 0,
            receiptPriceEth: 0,
            receiptKind: 'transfer_in',
            transactionHash: ''
          }
        )
        return [key, ledger] as const
      })
  )
  const ledgerInputs = {
    ...args,
    priceData: new Map(),
    exitPriceData,
    requirePriorPps: true
  }
  const ledgers = buildProtocolReturnLedgers({
    ...ledgerInputs,
    events,
    openingLedgers: new Map(openingLedgers),
    currentTimestamp: args.end
  })
  const pricesAtCutoff = buildAssetPricesUsd(args.metadata, priceData, args.end)
  const materialized = materializeProtocolReturnVaults({
    ...args,
    ledgers,
    currentTimestamp: args.end,
    requirePriorPps: true
  })
  const results = new Map(materialized.map((vault) => [toVaultKey(vault.chainId, vault.vaultAddress), vault]))
  const totals = new Map(
    args.positions.map(({ chainId, address, closingShares }) => {
      const key = toVaultKey(chainId, address)
      const vault = results.get(key)
      return [key, vault ? annualVaultEarningsUsd(vault, closingShares, pricesAtCutoff.get(key) ?? null) : null]
    })
  )
  const snapshots = args.timestamps.filter((timestamp) => timestamp >= args.start && timestamp < args.end)
  const positions = args.positions.map(({ chainId, address }) => {
    const key = toVaultKey(chainId, address)
    const asset = resolveNestedVaultTerminalAsset({ chainId, vaultAddress: address, vaultMetadata: args.metadata })
    const shares = snapshots.map((timestamp) =>
      getIndexedShareBalanceAtTimestamp(args.index, address, chainId, timestamp, true)
    )
    return { key, chainId, address, asset, shares }
  })
  const priceRequests = positions.flatMap(({ chainId, asset, shares }) =>
    asset ? [{ chainId, address: asset.address, timestamps: snapshots.filter((_, i) => shares[i]! > 0n) }] : []
  )
  const dailyPrices = await readPrices(mergePriceRequests(priceRequests))
  const eventsByVault = Map.groupBy(sortEvents(events), (event) => toVaultKey(event.chainId, event.familyVaultAddress))
  const dates = [args.start - 1, ...snapshots, args.end].map(timestampToDateString)
  const vaults = positions.map(({ key, chainId, address, asset, shares }) => {
    const assetPrices = asset && dailyPrices.get(`${getChainPrefix(chainId)}:${asset.address.toLowerCase()}`)
    // Assign each event to the first snapshot at or after its block timestamp.
    const snapshotEvents = Map.groupBy(
      eventsByVault.get(key) ?? [],
      (event) => findLastTimestampIndex(snapshots, event.blockTimestamp - 1) + 1
    )
    const opening = openingLedgers.get(key)
    const state = { ledgers: opening ? new Map([[key, opening]]) : new Map<string, TProtocolReturnLedger>() }
    const values = snapshots.map((timestamp, i) => {
      const intervalEvents = snapshotEvents.get(i)
      if (intervalEvents) {
        state.ledgers = buildProtocolReturnLedgers({
          ...ledgerInputs,
          events: intervalEvents,
          openingLedgers: state.ledgers,
          currentTimestamp: timestamp
        })
      }
      const [held] = materializeProtocolReturnVaults({
        ...ledgerInputs,
        ledgers: state.ledgers,
        currentTimestamp: timestamp
      })
      const price = assetPrices?.get(timestamp)
      const usd = price !== undefined && price > 0 && Number.isFinite(price) ? price : null
      return held ? annualVaultEarningsUsd(held, shares[i]!, usd) : shares[i] === 0n ? 0 : null
    })
    return { chainId, address, values: [0, ...values, totals.get(key) ?? null] }
  })
  return { totals, history: { dates, vaults } }
}

function buildPortfolioGrowthVault(
  vault: HoldingsPnLSimpleVault,
  latestAssetPriceUsd: number | null
): HoldingsPortfolioGrowthVault {
  const issues =
    latestAssetPriceUsd === null ? vault.issues : vault.issues.filter((issue) => issue !== 'missing_receipt_price')
  const baselineUsd = latestAssetPriceUsd === null ? 0 : vault.baselineUnderlying * latestAssetPriceUsd
  const baselineExposureUsdYears =
    latestAssetPriceUsd === null ? 0 : vault.baselineExposureUnderlyingYears * latestAssetPriceUsd
  const growthUsd = getGrowthUsd(vault, latestAssetPriceUsd)

  return {
    chainId: vault.chainId,
    vaultAddress: vault.vaultAddress,
    status: growthUsd === null && vaultStatus(issues) === 'ok' ? 'partial' : vaultStatus(issues),
    issues,
    baselineUsd,
    baselineExposureUsdYears,
    growthUnderlying: vault.growthUnderlying,
    growthUsd,
    growthPct: protocolReturnPct(vault.growthUnderlying, vault.baselineUnderlying),
    annualizedProtocolReturnPct: annualizedProtocolReturnPct(
      vault.growthUnderlying,
      vault.baselineExposureUnderlyingYears
    ),
    metadata: vault.metadata
  }
}

function buildPortfolioGrowth(
  vaults: HoldingsPnLSimpleVault[],
  generatedAt: string,
  assetPricesUsd: Map<string, number | null> = new Map()
): HoldingsPortfolioGrowthResponse {
  const growthVaults = vaults.map((vault) =>
    buildPortfolioGrowthVault(vault, assetPricesUsd.get(toVaultKey(vault.chainId, vault.vaultAddress)) ?? null)
  )
  const completeVaults = growthVaults.filter((vault) => vault.status === 'ok').length
  const partialVaults = growthVaults.length - completeVaults

  return {
    generatedAt,
    summary: {
      totalVaults: growthVaults.length,
      completeVaults,
      partialVaults,
      isComplete: partialVaults === 0
    },
    vaults: growthVaults
  }
}

function normalizeProtocolReturnPortfolioResponse(
  response: HoldingsProtocolReturnPortfolioResponse
): HoldingsProtocolReturnPortfolioResponse {
  return {
    ...response,
    growth: {
      ...response.growth,
      vaults: response.growth.vaults.map((vault) => ({
        ...vault,
        metadata: {
          ...vault.metadata,
          decimals: normalizeTokenDecimals(vault.metadata.decimals),
          assetDecimals: normalizeTokenDecimals(vault.metadata.assetDecimals)
        }
      }))
    }
  }
}

function buildSummary(vaults: HoldingsPnLSimpleVault[]): HoldingsPnLSimpleResponse['summary'] {
  const growthComplete = vaults.every((vault) => vault.growthWeightUsd !== null)
  const baselineWeightUsd = vaults.reduce((total, vault) => total + vault.baselineWeightUsd, 0)
  const growthWeightUsd = vaults.reduce((total, vault) => total + (vault.growthWeightUsd ?? 0), 0)
  const baselineExposureWeightUsdYears = vaults.reduce(
    (total, vault) => total + vault.baselineExposureWeightUsdYears,
    0
  )
  const realizedGrowthWeightUsd = vaults.reduce((total, vault) => total + vault.realizedGrowthWeightUsd, 0)
  const unrealizedGrowthWeightUsd = vaults.reduce((total, vault) => total + (vault.unrealizedGrowthWeightUsd ?? 0), 0)
  const completeVaults = vaults.filter((vault) => vault.status === 'ok').length
  const partialVaults = vaults.length - completeVaults

  return {
    totalVaults: vaults.length,
    completeVaults,
    partialVaults,
    baselineWeightUsd,
    growthWeightUsd,
    baselineExposureWeightUsdYears,
    realizedGrowthWeightUsd,
    unrealizedGrowthWeightUsd,
    protocolReturnPct: protocolReturnPct(growthComplete ? growthWeightUsd : null, baselineWeightUsd),
    annualizedProtocolReturnPct: annualizedProtocolReturnPct(
      growthComplete ? growthWeightUsd : null,
      baselineExposureWeightUsdYears
    ),
    isComplete: partialVaults === 0
  }
}

export function buildProtocolReturnHistorySeries(args: {
  events: TRawPnlEvent[]
  userAddress: string
  metadata: Map<string, VaultMetadata>
  ppsData: Map<string, Map<number, number>>
  priceData: Map<string, Map<number, number>>
  exitPriceData?: Map<string, Map<number, number>>
  ethPriceData?: Map<number, number>
  timestamps: number[]
  selectedVaultKey?: string
  selectedVaultKeys?: string[]
  growthIndexSeed?: { timestamp: number; growthIndex: number | null }
}): HoldingsPnLSimpleHistoryPoint[] {
  return calculateProtocolReturnHistorySeries(args).dataPoints
}

type TGrowthExclusions = { usd: Set<string>; eth: Set<string> }

function getProtocolReturnHistoryExclusions(
  timeline: Array<{ timestamp: number; event: TRawPnlEvent | null }>,
  eventContext: Parameters<typeof processEvent>[2]
): TGrowthExclusions {
  const excluded: TGrowthExclusions = { usd: new Set(), eth: new Set() }
  const ledgers = new Map<string, TProtocolReturnLedger>()
  const state = { initialized: false }
  const validate = (ledger: TProtocolReturnLedger, timestamp: number): void => {
    const key = toVaultKey(ledger.chainId, ledger.vaultAddress)
    if (excluded.usd.has(key)) {
      return
    }

    const valuation = ledger.lots.some((lot) => lot.shares > ZERO)
      ? resolveNestedVaultValuation({
          chainId: ledger.chainId,
          vaultAddress: ledger.vaultAddress,
          vaultMetadata: eventContext.metadata,
          ppsData: eventContext.ppsData,
          timestamp
        })
      : null
    const issues = ledgerIssues({
      ledger,
      metadata: eventContext.metadata.get(key),
      missingMetadata: valuation?.missingMetadata ?? false,
      currentPps: valuation?.pricePerShare ?? null
    })
    // Receipt-weighted growth does not need exit USD prices or PPS after a full exit.
    if (issues.some((issue) => issue !== 'missing_exit_price')) {
      excluded.usd.add(key)
      excluded.eth.add(key)
    } else if (ledger.missingReceiptEthPrice) {
      excluded.eth.add(key)
    }
  }

  // Check coverage before calculating returns, including gaps at other vaults' flow timestamps.
  timeline.forEach(({ timestamp, event }) => {
    if (state.initialized || event === null) {
      ledgers.forEach((ledger) => {
        validate(ledger, timestamp)
      })
    }
    if (event) {
      processEvent(ledgers, event, eventContext)
      const ledger = ledgers.get(toVaultKey(event.chainId, event.familyVaultAddress))
      if (state.initialized && ledger) {
        validate(ledger, timestamp)
      }
    } else {
      state.initialized = true
    }
  })
  return excluded
}

function calculateProtocolReturnHistorySeries(
  args: Parameters<typeof buildProtocolReturnHistorySeries>[0],
  observer?: {
    excludedVaultKeys?: TGrowthExclusions
    onValuation: (vaults: HoldingsPnLSimpleVault[], indexPointsPerGrowthUsd: number) => void
    onHistoryPoint: (
      timestamp: number,
      vaults: HoldingsPnLSimpleVault[],
      growthIndex: number | null,
      excludedVaultKeys: TGrowthExclusions
    ) => void
  }
): {
  dataPoints: HoldingsPnLSimpleHistoryPoint[]
  excludedVaultKeys: TGrowthExclusions
} {
  const userAddress = lowerCaseAddress(args.userAddress)
  const effectiveEvents = buildEffectiveSimpleEvents(args.events, userAddress)
  const groupedTransactions = groupEventsByTransaction(effectiveEvents)
  const ledgers = new Map<string, TProtocolReturnLedger>()
  const state = {
    initialized: false,
    indexValuationComplete: true,
    growthIndex: null as number | null,
    growthWeightUsd: 0,
    baselineWeightUsd: 0,
    openCapitalWeightUsd: 0
  }
  const selectedVaultKeys = args.selectedVaultKeys ?? (args.selectedVaultKey ? [args.selectedVaultKey] : [])
  const selectedVaultKeySet = new Set(selectedVaultKeys)
  const eventContext = {
    userAddress,
    metadata: args.metadata,
    ppsData: args.ppsData,
    priceData: args.priceData,
    exitPriceData: args.exitPriceData ?? args.priceData,
    ethPriceData: args.ethPriceData ?? new Map<number, number>(),
    useDailyPpsForFlows: true
  }
  const normalizedEvents = groupedTransactions.flatMap((txEvents) =>
    sortEvents(
      groupTransactionEventsByFamily(txEvents).flatMap((familyEvents) =>
        normalizeStakingWrapperEvents(familyEvents, userAddress)
      )
    )
  )
  const timeline: Array<{ timestamp: number; event: TRawPnlEvent | null }> = [
    ...normalizedEvents
      .filter((event) => event.blockTimestamp <= (args.timestamps.at(-1) ?? 0))
      .map((event) => ({ timestamp: event.blockTimestamp, event })),
    ...args.timestamps.map((timestamp) => ({ timestamp, event: null }))
  ].toSorted(
    (left, right) => left.timestamp - right.timestamp || Number(left.event === null) - Number(right.event === null)
  )
  const excludedVaultKeys = observer?.excludedVaultKeys ?? getProtocolReturnHistoryExclusions(timeline, eventContext)
  const growthIndexSeed = excludedVaultKeys.eth.size === 0 ? args.growthIndexSeed : undefined
  const markGrowthIndex = (timestamp: number, afterReceipt = false) => {
    const vaults = materializeProtocolReturnVaults({
      ledgers,
      metadata: args.metadata,
      ppsData: args.ppsData,
      currentTimestamp: timestamp
    })
    const indexVaults = vaults.filter(
      (vault) => !excludedVaultKeys.usd.has(toVaultKey(vault.chainId, vault.vaultAddress))
    )
    const indexSummary = buildSummary(indexVaults)
    const receivedCapital = afterReceipt ? Math.max(0, indexSummary.baselineWeightUsd - state.baselineWeightUsd) : 0
    const capitalWeightUsd = state.openCapitalWeightUsd + receivedCapital
    // Attribute each vault before netting returns, including intervals whose gains and losses cancel.
    const indexPointsPerGrowthUsd =
      state.initialized && state.indexValuationComplete && capitalWeightUsd > 0
        ? (state.growthIndex ?? 100) / capitalWeightUsd
        : 0
    // An unknown cached return cannot be linked later by silently starting again at 100.
    state.growthIndex = !state.indexValuationComplete
      ? null
      : state.initialized
        ? advanceGrowthIndex({
            previousIndex: state.growthIndex,
            deltaGrowthWeightUsd: indexSummary.growthWeightUsd - state.growthWeightUsd,
            capitalWeightUsd
          })
        : indexSummary.baselineWeightUsd > 0 || indexSummary.growthWeightUsd !== 0
          ? 100
          : null
    state.growthWeightUsd = indexSummary.growthWeightUsd
    state.baselineWeightUsd = indexSummary.baselineWeightUsd
    // Previously withdrawn gains are not capital in the next holding period.
    state.openCapitalWeightUsd =
      Array.from(ledgers.entries()).reduce(
        (total, [key, ledger]) =>
          total + (excludedVaultKeys.usd.has(key) ? 0 : getOutstandingBaselineWeightUsd(ledger.lots)),
        0
      ) + indexSummary.unrealizedGrowthWeightUsd
    observer?.onValuation(indexVaults, indexPointsPerGrowthUsd)
    return { vaults, summary: indexSummary, indexVaults }
  }

  return {
    excludedVaultKeys,
    dataPoints: timeline.reduce<HoldingsPnLSimpleHistoryPoint[]>((history, { timestamp, event }) => {
      if (event) {
        // Value existing capital before the flow and its exact receipt/exit adjustment afterwards.
        if (state.initialized) {
          markGrowthIndex(timestamp)
        }
        processEvent(ledgers, event, eventContext)
        if (state.initialized) {
          markGrowthIndex(timestamp, true)
        }
        return history
      }

      ledgers.forEach((ledger, key) => {
        ledgers.set(key, accrueLedgerExposure(ledger, timestamp))
      })
      const { vaults, summary, indexVaults } = markGrowthIndex(timestamp)
      state.initialized = true
      if (state.indexValuationComplete && growthIndexSeed?.timestamp === timestamp) {
        state.growthIndex = growthIndexSeed.growthIndex
        if (state.growthIndex === null && (summary.baselineWeightUsd > 0 || summary.growthWeightUsd !== 0)) {
          state.indexValuationComplete = false
        }
      }
      observer?.onHistoryPoint(timestamp, vaults, state.growthIndex, excludedVaultKeys)
      const selectedVaults = selectedVaultKeys.length
        ? vaults.filter((vault) => selectedVaultKeySet.has(toVaultKey(vault.chainId, vault.vaultAddress)))
        : []
      history.push({
        date: timestampToDateString(timestamp),
        timestamp,
        growthWeightUsd: sumAvailable(indexVaults.map((vault) => vault.growthWeightUsd)),
        growthWeightEth: sumAvailable(
          vaults
            .filter((vault) => !excludedVaultKeys.eth.has(toVaultKey(vault.chainId, vault.vaultAddress)))
            .map((vault) => vault.growthWeightEth)
        ),
        protocolReturnPct: summary.protocolReturnPct,
        annualizedProtocolReturnPct: summary.annualizedProtocolReturnPct,
        growthIndex: state.growthIndex,
        ...(selectedVaultKeys.length > 0
          ? {
              currentUnderlying: sumAvailable(selectedVaults.map((vault) => vault.currentUnderlying)),
              growthUnderlying: sumAvailable(selectedVaults.map((vault) => vault.growthUnderlying)),
              sharesFormatted: selectedVaults.reduce((sum, vault) => sum + vault.sharesFormatted, 0),
              pricePerShare: selectedVaults.length === 1 ? selectedVaults[0]!.pricePerShare : 0
            }
          : {})
      })
      return history
    }, [])
  }
}

function createProtocolReturnFamilyHistoryObserver(selectedVaults: HoldingsPnLSimpleVault[]) {
  const selectedVaultKeys = new Set(selectedVaults.map((vault) => toVaultKey(vault.chainId, vault.vaultAddress)))
  const selectedVaultsByKey = new Map(
    selectedVaults.map((vault) => [toVaultKey(vault.chainId, vault.vaultAddress), vault] as const)
  )
  const familyPointMap = new Map<string, HoldingsPnLSimpleHistoryFamilyPoint[]>(
    Array.from(selectedVaultKeys, (key) => [key, []] as const)
  )

  const previousFamilyGrowthWeightUsd = new Map<string, number>(
    Array.from(selectedVaultKeys, (key) => [key, 0] as const)
  )
  const familyIndexContribution = new Map<string, number>(Array.from(selectedVaultKeys, (key) => [key, 0] as const))
  const familyIndexState = new Map<
    string,
    {
      growthIndex: number | null
      previousPps: number | null
      wasOpen: boolean
    }
  >(
    Array.from(
      selectedVaultKeys,
      (key) =>
        [
          key,
          {
            growthIndex: null,
            previousPps: null,
            wasOpen: false
          }
        ] as const
    )
  )

  return {
    onValuation: (vaults: HoldingsPnLSimpleVault[], indexPointsPerGrowthUsd: number) => {
      vaults.forEach((vault) => {
        const key = toVaultKey(vault.chainId, vault.vaultAddress)
        const currentGrowth = vault.growthWeightUsd ?? 0
        if (selectedVaultKeys.has(key)) {
          const deltaGrowth = currentGrowth - (previousFamilyGrowthWeightUsd.get(key) ?? 0)
          familyIndexContribution.set(
            key,
            (familyIndexContribution.get(key) ?? 0) + deltaGrowth * indexPointsPerGrowthUsd
          )
        }
        previousFamilyGrowthWeightUsd.set(key, currentGrowth)
      })
    },
    onHistoryPoint: (
      timestamp: number,
      vaults: HoldingsPnLSimpleVault[],
      growthIndex: number | null,
      excludedVaultKeys?: TGrowthExclusions
    ) => {
      const vaultsByKey = new Map(vaults.map((vault) => [toVaultKey(vault.chainId, vault.vaultAddress), vault]))
      selectedVaultKeys.forEach((vaultKey) => {
        const familyVault = vaultsByKey.get(vaultKey)
        const state = familyIndexState.get(vaultKey)

        if (!state) {
          return
        }

        const hasOpenPosition = (familyVault?.sharesFormatted ?? 0) > 0
        const currentPps = familyVault?.pricePerShare ?? null
        const closesPosition = state.wasOpen && !hasOpenPosition

        state.growthIndex = advanceVaultPerformanceIndex({
          previousIndex: state.growthIndex,
          previousPps: state.previousPps,
          currentPps,
          wasOpen: state.wasOpen,
          isOpen: hasOpenPosition
        })
        state.previousPps = hasOpenPosition && currentPps !== null && currentPps > 0 ? currentPps : null
        state.wasOpen = hasOpenPosition

        familyPointMap.get(vaultKey)?.push({
          timestamp,
          growthWeightUsd: excludedVaultKeys?.usd.has(vaultKey) ? null : familyVault ? familyVault.growthWeightUsd : 0,
          growthWeightEth: excludedVaultKeys?.eth.has(vaultKey) ? null : familyVault ? familyVault.growthWeightEth : 0,
          growthIndex: hasOpenPosition || closesPosition ? state.growthIndex : null,
          growthIndexContribution:
            !excludedVaultKeys?.usd.has(vaultKey) && typeof growthIndex === 'number'
              ? (familyIndexContribution.get(vaultKey) ?? 0)
              : null
        })
      })
    },
    familySeries: Array.from(selectedVaultKeys).flatMap((vaultKey) => {
      const selectedVault = selectedVaultsByKey.get(vaultKey)
      const points = familyPointMap.get(vaultKey)

      if (!selectedVault || !points) {
        return []
      }

      return [
        {
          chainId: selectedVault.chainId,
          vaultAddress: selectedVault.vaultAddress,
          symbol: selectedVault.metadata.symbol,
          status: selectedVault.status,
          dataPoints: points
        }
      ]
    })
  }
}

export function buildProtocolReturnFamilyHistorySeries(args: {
  events: TRawPnlEvent[]
  userAddress: string
  metadata: Map<string, VaultMetadata>
  ppsData: Map<string, Map<number, number>>
  priceData: Map<string, Map<number, number>>
  exitPriceData?: Map<string, Map<number, number>>
  ethPriceData?: Map<number, number>
  timestamps: number[]
  selectedVaults: HoldingsPnLSimpleVault[]
  portfolioPoints?: HoldingsPnLSimpleHistoryPoint[]
  excludedVaultKeys?: TGrowthExclusions
}): HoldingsPnLSimpleHistoryFamilySeries[] {
  if (args.selectedVaults.length === 0) {
    return []
  }
  const observer = createProtocolReturnFamilyHistoryObserver(args.selectedVaults)
  const portfolioPointByTimestamp = new Map(
    (args.portfolioPoints ?? []).map((point) => [point.timestamp, point] as const)
  )
  const firstPortfolioPoint = args.portfolioPoints?.[0]
  calculateProtocolReturnHistorySeries(
    {
      ...args,
      growthIndexSeed: firstPortfolioPoint
        ? { timestamp: firstPortfolioPoint.timestamp, growthIndex: firstPortfolioPoint.growthIndex }
        : undefined
    },
    {
      ...observer,
      excludedVaultKeys: args.excludedVaultKeys,
      onHistoryPoint: (timestamp, vaults) =>
        observer.onHistoryPoint(
          timestamp,
          vaults,
          portfolioPointByTimestamp.get(timestamp)?.growthIndex ?? null,
          args.excludedVaultKeys
        )
    }
  )
  return observer.familySeries
}

export function buildProtocolReturnHistoryWithFamilies(
  args: Parameters<typeof buildProtocolReturnHistorySeries>[0] & { selectedVaults: HoldingsPnLSimpleVault[] }
) {
  const observer = args.selectedVaults.length
    ? createProtocolReturnFamilyHistoryObserver(args.selectedVaults)
    : undefined
  const history = calculateProtocolReturnHistorySeries(args, observer)
  return { ...history, familySeries: observer?.familySeries ?? [] }
}

async function calculateHoldingsProtocolReturnHistory(
  userAddress: string,
  timeframe: '1y' | 'all' = '1y',
  requestedVaultFilters: Array<{ chainId: number; vaultAddress: string }> | undefined,
  settledAddressContext: TSettledAddressScopedContextSource,
  cached?: CachedProtocolReturnHistory<HoldingsProtocolReturnPortfolioResponse> | null,
  bundleMembers?: ReadonlySet<string>
): Promise<TProtocolReturnHistoryCalculation> {
  debugLog('protocol-return-history', 'starting holdings protocol return history calculation', {
    timeframe
  })
  reportHoldingsProgress(12, 'Fetching historical user data', 'Starting protocol return history')

  const requestedVaults = normalizeProtocolReturnVaultFilters(requestedVaultFilters)
  const singleRequestedVault = requestedVaults?.length === 1 ? requestedVaults[0] : undefined
  const baseContext = await resolveSettledAddressScopedContext(settledAddressContext)
  const selection = selectEvents(baseContext, singleRequestedVault)
  const selectedEvents = filterEventsByRequestedVaults(selection.events, requestedVaults)
  const settledSelectedEvents = selectedEvents.filter((event) => event.blockTimestamp <= baseContext.maxTimestamp)
  const settledVaultIdentifiers = getVaultIdentifiers(settledSelectedEvents)
  const ppsContextPromise = getSettledPpsContext({
    userAddress,
    requestedVault: singleRequestedVault,
    ...(requestedVaults === undefined ? {} : { vaultIdentifiers: settledVaultIdentifiers }),
    context: baseContext
  })
  void ppsContextPromise.catch(() => undefined)
  reportHoldingsProgress(
    30,
    'Loaded wallet events and started vault share prices',
    `${settledSelectedEvents.length} settled events`
  )
  const rawEvents = await enrichSimpleHistoryRawEvents({
    events: settledSelectedEvents,
    maxTimestamp: baseContext.maxTimestamp
  })
  reportHoldingsProgress(40, 'Enriched historical wallet events', `${rawEvents.length} events`)
  const effectiveRawEvents = bundleMembers
    ? projectBundleGrowthEvents(rawEvents, bundleMembers, userAddress)
    : rawEvents
  const settledEvents = effectiveRawEvents.filter((event) => event.blockTimestamp <= baseContext.maxTimestamp)
  const timestamps = getProtocolReturnTimestamps(settledEvents, timeframe, baseContext.latestSettledDayTimestamp)
  const latestTimestamp = timestamps[timestamps.length - 1] ?? baseContext.maxTimestamp
  const filteredVaultIdentifiers = filterVaultIdentifiersByRequestedVaults(
    getVaultIdentifiers(settledEvents),
    requestedVaults
  )
  const vaultMetadata = baseContext.vaultMetadata

  if (settledEvents.length === 0 || filteredVaultIdentifiers.length === 0) {
    await ppsContextPromise
    const generatedAt = new Date().toISOString()
    reportHoldingsProgress(94, 'No historical protocol return events found', null)
    return {
      response: {
        address: lowerCaseAddress(userAddress),
        version: 'all',
        timeframe,
        generatedAt,
        summary: {
          totalVaults: 0,
          completeVaults: 0,
          partialVaults: 0,
          recommendedGrowthDisplay: 'index',
          recommendedGrowthDisplayReason: 'mixed',
          openBaselineCompositionUsd: {
            stable: 0,
            ethFamily: 0,
            other: 0
          },
          isComplete: true
        },
        dataPoints: [],
        familySeries: []
      },
      growth: buildPortfolioGrowth([], generatedAt),
      vaults: [],
      failedPriceBatches: 0,
      failedPpsVaults: 0,
      failedMetadataVaults: 0
    }
  }

  const baseReceiptPriceRequests = buildReceiptPriceRequests({
    events: settledEvents,
    metadata: vaultMetadata,
    userAddress,
    currentTimestamp: latestTimestamp
  })
  const baseExitPriceRequests = buildExitPriceRequests({
    events: settledEvents,
    metadata: vaultMetadata,
    userAddress
  })
  const receiptPriceRequests = expandNestedVaultAssetPriceRequests(baseReceiptPriceRequests, vaultMetadata)
  const exitPriceRequests = expandNestedVaultAssetPriceRequests(baseExitPriceRequests, vaultMetadata)
  const basePriceRequests = mergePriceRequests(baseReceiptPriceRequests, baseExitPriceRequests)
  const currentPriceRequests = filteredVaultIdentifiers.flatMap((vault) => {
    const asset = resolveNestedVaultTerminalAsset({ ...vault, vaultMetadata })
    return asset ? [{ chainId: vault.chainId, address: asset.address, timestamps: [latestTimestamp] }] : []
  })
  const priceRequests = mergePriceRequests(
    expandNestedVaultAssetPriceRequests(basePriceRequests, vaultMetadata),
    currentPriceRequests
  )
  const ethReceiptPriceTimestamps = Array.from(
    new Set(receiptPriceRequests.flatMap((request) => request.timestamps))
  ).sort((left, right) => left - right)

  const ppsIdentifiers = mergeVaultIdentifiers([
    ...filteredVaultIdentifiers,
    ...getNestedVaultPpsIdentifiersFromPriceRequests(basePriceRequests, vaultMetadata)
  ])
  reportHoldingsProgress(
    52,
    'Prepared historical price requests',
    `${priceRequests.length} asset price series, ${ethReceiptPriceTimestamps.length} ETH receipt price points, ${ppsIdentifiers.length} PPS series`
  )
  const [settledContext, receiptPriceResult, ethPriceResult] = await Promise.all([
    ppsContextPromise,
    fetchReceiptPrices(priceRequests),
    fetchEthReceiptPrices(ethReceiptPriceTimestamps)
  ])
  const fetchedPriceData = receiptPriceResult.priceData
  const assetPricesUsd = buildAssetPricesUsd(vaultMetadata, fetchedPriceData, latestTimestamp)
  const ethPriceData = ethPriceResult.priceData
  reportHoldingsProgress(72, 'Fetched historical asset prices', `${priceRequests.length} price series`)
  const priceData = deriveNestedVaultAssetPriceData({
    priceData: selectPriceDataForRequests(fetchedPriceData, receiptPriceRequests),
    priceRequests: receiptPriceRequests,
    vaultMetadata,
    ppsData: settledContext.ppsData
  })
  const exitPriceData = deriveNestedVaultAssetPriceData({
    priceData: selectPriceDataForRequests(fetchedPriceData, exitPriceRequests),
    priceRequests: exitPriceRequests,
    vaultMetadata,
    ppsData: settledContext.ppsData,
    underlyingPriceLookup: 'exact'
  })

  const finalLedgers = buildProtocolReturnLedgers({
    events: settledEvents,
    userAddress,
    metadata: vaultMetadata,
    ppsData: settledContext.ppsData,
    priceData,
    exitPriceData,
    ethPriceData,
    currentTimestamp: latestTimestamp
  })
  const finalVaults = materializeProtocolReturnVaults({
    ledgers: finalLedgers,
    metadata: vaultMetadata,
    ppsData: settledContext.ppsData,
    currentTimestamp: latestTimestamp
  })
  reportHoldingsProgress(82, 'Calculated protocol return ledgers', `${finalVaults.length} vaults`)
  const eligibleHistoryFamilies = finalVaults.filter(
    (vault) => vault.growthUnderlying !== null && vault.baselineUnderlying > 0
  )
  const tailPlan = getProtocolReturnHistoryTailPlan({
    cached: cached ?? null,
    userAddress,
    timeframe,
    timestamps
  })
  const selectedVaultKeys = requestedVaults
    ? filteredVaultIdentifiers.map((vault) => toVaultKey(vault.chainId, vault.vaultAddress))
    : undefined
  const buildHistory = (
    historyTimestamps: number[],
    growthIndexSeed?: { timestamp: number; growthIndex: number | null },
    includeFamilies = true
  ) =>
    buildProtocolReturnHistoryWithFamilies({
      events: settledEvents,
      userAddress,
      metadata: vaultMetadata,
      ppsData: settledContext.ppsData,
      priceData,
      exitPriceData,
      ethPriceData,
      timestamps: historyTimestamps,
      selectedVaultKeys,
      selectedVaults: includeFamilies && !requestedVaults ? eligibleHistoryFamilies : [],
      ...(growthIndexSeed ? { growthIndexSeed } : {})
    })
  const tailResult = buildHistory(tailPlan?.calculationTimestamps ?? timestamps, tailPlan?.growthIndexSeed, !tailPlan)
  const tailHistory = tailResult.dataPoints
  const canAppend = Boolean(
    tailPlan &&
      cached &&
      tailResult.excludedVaultKeys.eth.size === 0 &&
      tailHistory[0] &&
      isProtocolReturnHistoryOverlapEqual(tailPlan.cachedPoints[tailPlan.cachedPoints.length - 1]!, tailHistory[0]) &&
      haveSameProtocolReturnVaults(cached.response, finalVaults)
  )
  const historyResult = tailPlan && !canAppend ? buildHistory(timestamps) : tailResult
  const history = tailPlan && canAppend ? [...tailPlan.cachedPoints, ...tailHistory.slice(1)] : historyResult.dataPoints
  const excludedVaultKeys = historyResult.excludedVaultKeys
  debugLog(
    'protocol-return-history',
    tailPlan && canAppend ? 'appended missing protocol return dates' : 'rebuilt protocol return history',
    {
      cachedSettledDate: cached?.settledDate ?? null,
      requestedSettledDate: timestampToDateString(latestTimestamp),
      cachedPoints: tailPlan && canAppend ? tailPlan.cachedPoints.length : 0,
      calculatedPoints: tailPlan && canAppend ? tailPlan.calculationTimestamps.length : timestamps.length,
      overlapMatched: tailPlan ? canAppend : null
    }
  )
  // Appended totals retain their cached Index seed; full rebuilds collect both series in one pass.
  const familySeries =
    tailPlan && canAppend
      ? buildProtocolReturnFamilyHistorySeries({
          events: settledEvents,
          userAddress,
          metadata: vaultMetadata,
          ppsData: settledContext.ppsData,
          priceData,
          exitPriceData,
          ethPriceData,
          timestamps,
          selectedVaults: requestedVaults ? [] : eligibleHistoryFamilies,
          portfolioPoints: history,
          excludedVaultKeys
        })
      : historyResult.familySeries
  reportHoldingsProgress(92, 'Built historical chart series', `${history.length} chart points`)
  const openBaselineCompositionUsd = buildOpenBaselineCompositionUsd({
    ledgers: finalLedgers,
    metadata: vaultMetadata
  })
  const { recommendedGrowthDisplay, recommendedGrowthDisplayReason } =
    resolveRecommendedGrowthDisplay(openBaselineCompositionUsd)
  const generatedAt = new Date().toISOString()

  debugLog('protocol-return-history', 'completed holdings protocol return history calculation', {
    timeframe,
    points: history.length,
    totalVaults: finalVaults.length,
    addressDeposits: settledContext.events.deposits.length,
    addressWithdrawals: settledContext.events.withdrawals.length,
    addressTransfersIn: settledContext.events.transfersIn.length,
    addressTransfersOut: settledContext.events.transfersOut.length,
    ppsResolved: settledContext.ppsData.size,
    ppsRequested: settledContext.ppsIdentifiers.length,
    recommendedGrowthDisplay,
    recommendedGrowthDisplayReason
  })

  return {
    response: {
      address: lowerCaseAddress(userAddress),
      version: 'all',
      timeframe,
      generatedAt,
      summary: {
        totalVaults: finalVaults.length,
        completeVaults: finalVaults.filter((vault) => vault.status === 'ok').length,
        partialVaults: finalVaults.filter((vault) => vault.status !== 'ok').length,
        recommendedGrowthDisplay,
        recommendedGrowthDisplayReason,
        openBaselineCompositionUsd,
        incompleteVaults: finalVaults.flatMap((vault) =>
          vault.status === 'ok'
            ? []
            : [
                {
                  chainId: vault.chainId,
                  vaultAddress: vault.vaultAddress,
                  symbol: vault.metadata.symbol,
                  tokenAddress: vault.metadata.tokenAddress,
                  status: vault.status,
                  issues: vault.issues
                }
              ]
        ),
        growthIsPartial: {
          usd: excludedVaultKeys.usd.size > 0,
          eth: excludedVaultKeys.eth.size > 0,
          index: excludedVaultKeys.usd.size > 0
        },
        isComplete: finalVaults.every((vault) => vault.status === 'ok')
      },
      dataPoints: history,
      familySeries
    },
    growth: buildPortfolioGrowth(finalVaults, generatedAt, assetPricesUsd),
    vaults: ppsIdentifiers,
    failedPriceBatches: receiptPriceResult.failedBatches + ethPriceResult.failedBatches,
    failedPpsVaults: getPpsFetchFailedVaults(settledContext.ppsData),
    failedMetadataVaults: settledContext.metadataFetchFailedVaults ?? 0
  }
}

export async function getHoldingsProtocolReturnPortfolio(
  userAddress: string,
  timeframe: '1y' | 'all' = '1y',
  requestedVaultFilters?: Array<{ chainId: number; vaultAddress: string }>,
  settledAddressContext?: TSettledAddressScopedContextSource,
  bundleMembers?: ReadonlySet<string>,
  latestSettledDayTimestamp = getLatestSettledHoldingsDayTimestamp()
): Promise<HoldingsProtocolReturnPortfolioResponse> {
  const requestedVaults = normalizeProtocolReturnVaultFilters(requestedVaultFilters)
  const cacheIdentity = getProtocolReturnHistoryCacheIdentity({
    userAddress,
    timeframe,
    requestedVaults
  })
  const cacheKey = getProtocolReturnHistoryCacheKey(cacheIdentity)
  const settledDate = timestampToDateString(toSettledDayTimestamp(latestSettledDayTimestamp))
  const inFlightKey = `${cacheKey}:${settledDate}`
  const inFlightEntry = inFlightProtocolReturnHistoryRequests.get(inFlightKey)

  if (inFlightEntry) {
    debugLog('protocol-return-history', 'reusing in-flight protocol return history request', { cacheKey })
    if (!inFlightEntry.subscribe(getHoldingsProgressReporter())) {
      reportHoldingsProgress(20, 'Reusing historical user data request', null)
    }
    return inFlightEntry.request
  }

  const progressBroadcaster = createProtocolReturnProgressBroadcaster(getHoldingsProgressReporter())
  const request = withHoldingsProgressReporter(progressBroadcaster.report, async () => {
    const cached = await getCachedProtocolReturnHistorySnapshot<HoldingsProtocolReturnPortfolioResponse>(
      cacheIdentity,
      settledDate
    )

    if (cached?.settledDate === settledDate) {
      const normalizedCachedResponse = normalizeProtocolReturnPortfolioResponse(cached.response)
      reportHoldingsProgress(
        94,
        'Loaded cached protocol return history',
        `${normalizedCachedResponse.protocolReturn.dataPoints.length} chart points`
      )
      if (normalizedCachedResponse.protocolReturn.familySeries.length === 0) {
        return normalizedCachedResponse
      }

      return {
        ...normalizedCachedResponse,
        protocolReturn: {
          ...normalizedCachedResponse.protocolReturn,
          familySeries: selectProtocolReturnFamilySeriesCandidates(
            normalizedCachedResponse.protocolReturn.familySeries,
            normalizedCachedResponse.protocolReturn.timeframe
          )
        }
      }
    }

    const calculationStartedAt = Date.now()
    const calculation = await calculateHoldingsProtocolReturnHistory(
      userAddress,
      timeframe,
      requestedVaultFilters,
      settledAddressContext ?? (() => getSettledAddressScopedContext({ userAddress, latestSettledDayTimestamp })),
      cached,
      bundleMembers
    )

    const compactProtocolReturn = {
      ...calculation.response,
      familySeries: selectProtocolReturnFamilySeriesCandidates(
        calculation.response.familySeries,
        calculation.response.timeframe
      )
    }
    const compactResponse = normalizeProtocolReturnPortfolioResponse({
      protocolReturn: compactProtocolReturn,
      growth: calculation.growth
    })
    const failedUpstreamFetches =
      calculation.failedPriceBatches + calculation.failedPpsVaults + calculation.failedMetadataVaults

    if (compactProtocolReturn.summary.totalVaults > 0 && failedUpstreamFetches === 0) {
      await saveCachedProtocolReturnHistory(
        cacheIdentity,
        settledDate,
        calculation.vaults.map((vault) => ({ address: vault.vaultAddress, chainId: vault.chainId })),
        compactResponse,
        calculationStartedAt
      )
    } else if (compactProtocolReturn.summary.totalVaults === 0) {
      debugLog('protocol-return-history', 'skipping empty protocol return history cache save')
    } else {
      debugLog('protocol-return-history', 'skipping protocol return history cache save after upstream fetch failures', {
        failedPriceBatches: calculation.failedPriceBatches,
        failedPpsVaults: calculation.failedPpsVaults,
        failedMetadataVaults: calculation.failedMetadataVaults
      })
    }

    return compactResponse
  }).finally(() => {
    inFlightProtocolReturnHistoryRequests.delete(inFlightKey)
  })

  inFlightProtocolReturnHistoryRequests.set(inFlightKey, {
    request,
    subscribe: progressBroadcaster.subscribe
  })
  return request
}

export async function getHoldingsBundleGrowth(
  addresses: string[],
  timeframe: '1y' | 'all',
  vault?: TProtocolReturnVaultFilter & { valueMode: 'underlying' | 'usd' }
): Promise<HoldingsProtocolReturnPortfolioResponse & { balanceData?: Array<{ date: string; value: number | null }> }> {
  const members = [...new Set(addresses.map(lowerCaseAddress))].sort()
  const first = members[0]
  if (!first) throw new Error('Bundle growth requires a wallet.')
  const isBundle = members.length > 1
  const latestSettledDayTimestamp = getLatestSettledHoldingsDayTimestamp()
  const identity = isBundle ? getBundleGrowthIdentity(members) : first
  const requestedVaults = vault ? getVaultUserHistoryVaults(vault) : undefined
  const context: { promise?: Promise<TSettledAddressScopedContext> } = {}
  const loadContext = () =>
    (context.promise ??= isBundle
      ? loadBundleGrowthContext(members, identity, latestSettledDayTimestamp)
      : getSettledAddressScopedContext({ userAddress: first, latestSettledDayTimestamp }))
  const growth = getHoldingsProtocolReturnPortfolio(
    identity,
    timeframe,
    requestedVaults,
    isBundle || vault?.valueMode === 'usd' ? loadContext : undefined,
    isBundle ? new Set(members) : undefined,
    latestSettledDayTimestamp
  )
  if (vault?.valueMode !== 'usd') return growth

  const [result, balances] = await Promise.all([
    growth,
    getHistoricalHoldingsChart(identity, 'usd', timeframe, requestedVaults, loadContext(), undefined, true)
  ])
  return {
    ...result,
    balanceData: balances.dataPoints.map(({ date, value, coverage }) => ({
      date,
      value: coverage === 'complete' ? value : null
    }))
  }
}

export async function getHoldingsProtocolReturnHistory(
  userAddress: string,
  timeframe: '1y' | 'all' = '1y',
  requestedVaultFilters?: Array<{ chainId: number; vaultAddress: string }>,
  settledAddressContext?: TSettledAddressScopedContextSource,
  latestSettledDayTimestamp?: number
): Promise<HoldingsPnLSimpleHistoryResponse> {
  const portfolio = await getHoldingsProtocolReturnPortfolio(
    userAddress,
    timeframe,
    requestedVaultFilters,
    settledAddressContext,
    undefined,
    latestSettledDayTimestamp
  )

  return portfolio.protocolReturn
}
