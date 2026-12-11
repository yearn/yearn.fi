import type { DepositEvent, TransferEvent, VaultMetadata, WithdrawEvent } from '../types'
import {
  fetchDirectV2VaultActionForActivity,
  fetchIsRewardClaimForActivity,
  fetchRouterInputAssetForActivity,
  fetchRouterOutputAssetForActivity,
  fetchYcrvZapInputAssetForActivity,
  fetchZapperV2ZapForActivity,
  fetchZapperV2ZapOutForActivity,
  type TActivityInputAsset,
  type TActivityOutputAsset,
  type TDirectV2VaultAction,
  type TZapperV2Zap,
  type TZapperV2ZapOut
} from './activityReceiptEnrichment'
import type { TransactionActivityEvents } from './graphql'
import { fetchActivityEventsByTransactionHashes, fetchRecentAddressScopedActivityEvents } from './graphql'
import {
  formatAmount,
  isKnownCompatibleAssetVaultRollover,
  lowerCaseAddress,
  minBigInt,
  toVaultKey,
  ZERO
} from './pnlShared'
import { getFamilyVaultAddress, isStakingVault } from './staking'
import { fetchMultipleVaultsMetadata } from './vaults'

export type HoldingsActivityAction = 'deposit' | 'withdraw' | 'stake' | 'unstake' | 'transfer' | 'swap'
export type HoldingsActivityTypeFilter = HoldingsActivityAction | 'all'
export type HoldingsActivityDisplayType = 'reward_claim' | 'zap'

export interface HoldingsActivityFilters {
  type?: HoldingsActivityTypeFilter
  chainId?: number | null
  startTimestamp?: number | null
  endTimestamp?: number | null
}

export interface HoldingsActivityEntry {
  chainId: number
  txHash: string
  timestamp: number
  action: HoldingsActivityAction
  displayType?: HoldingsActivityDisplayType | null
  transferDirection: 'in' | 'out' | null
  vaultAddress: string
  familyVaultAddress: string
  assetSymbol: string | null
  assetAmount: string
  assetAmountFormatted: number | null
  inputTokenAddress: string | null
  inputTokenSymbol: string | null
  inputTokenAmount: string | null
  inputTokenAmountFormatted: number | null
  outputTokenAddress: string | null
  outputTokenSymbol: string | null
  outputTokenAmount: string | null
  outputTokenAmountFormatted: number | null
  shareAmount: string
  shareAmountFormatted: number | null
  status: 'ok' | 'missing_metadata'
}

export interface HoldingsActivityResponse {
  address: string
  version: 'all'
  limit: number
  offset: number
  pageInfo: {
    hasMore: boolean
    nextOffset: number | null
  }
  entries: HoldingsActivityEntry[]
}

type TActivityScopes = {
  address: boolean
  tx: boolean
}

type TActivityEvent =
  | {
      kind: 'deposit'
      id: string
      chainId: number
      vaultAddress: string
      familyVaultAddress: string
      isStakingVault: boolean
      blockNumber: number
      blockTimestamp: number
      logIndex: number
      transactionHash: string
      owner: string
      sender: string
      assets: bigint
      shares: bigint
      scopes: TActivityScopes
    }
  | {
      kind: 'withdrawal'
      id: string
      chainId: number
      vaultAddress: string
      familyVaultAddress: string
      isStakingVault: boolean
      blockNumber: number
      blockTimestamp: number
      logIndex: number
      transactionHash: string
      assets: bigint
      shares: bigint
      scopes: TActivityScopes
    }
  | {
      kind: 'transfer'
      id: string
      chainId: number
      vaultAddress: string
      familyVaultAddress: string
      isStakingVault: boolean
      blockNumber: number
      blockTimestamp: number
      logIndex: number
      transactionHash: string
      sender: string
      receiver: string
      shares: bigint
      scopes: TActivityScopes
    }

type TResolvedActivityEvent = {
  chainId: number
  txHash: string
  timestamp: number
  blockNumber: number
  logIndex: number
  vaultAddress: string
  familyVaultAddress: string
  action: HoldingsActivityAction
  displayType: HoldingsActivityDisplayType | null
  transferDirection: 'in' | 'out' | null
  assets: bigint
  shares: bigint
  owner: string | null
  sender: string | null
  inputAsset: TActivityInputAsset | null
  outputAsset: TActivityOutputAsset | null
  usesRouter: boolean
}

type TResolvedActivityEntry = readonly [string, TResolvedActivityEvent]
type TDirectV2VaultActionEntry = readonly [string, TDirectV2VaultAction]
type TZapperV2ZapEntry = readonly [string, TZapperV2Zap | TZapperV2ZapOut]

type TRecentActivityWindow = {
  candidateEvents: TActivityEvent[]
  hasPotentialMore: boolean
}

type TDepositWithdrawalSums = {
  assets: bigint
  shares: bigint
  latestEvent: Extract<TActivityEvent, { kind: 'deposit' | 'withdrawal' }> | null
}

type TNormalizedActivityFilters = {
  type: HoldingsActivityTypeFilter
  chainId: number | null
  startTimestamp: number | null
  endTimestamp: number | null
}

const MAX_FILTERED_ACTIVITY_TRANSACTIONS = 500
const MAX_FILTERED_ACTIVITY_ATTEMPTS = 5
const MAX_RECENT_ACTIVITY_WINDOW_ATTEMPTS = 5
const MIN_RECENT_ACTIVITY_EVENTS_PER_SOURCE = 200
const RECENT_ACTIVITY_EVENTS_PER_TRANSACTION_TARGET = 4
const MAX_RECENT_ACTIVITY_EVENTS_PER_SOURCE = 1000
const DEFAULT_ACTIVITY_FILTERS: TNormalizedActivityFilters = {
  type: 'all',
  chainId: null,
  startTimestamp: null,
  endTimestamp: null
}

function compareStringDesc(a: string, b: string): number {
  if (a === b) {
    return 0
  }

  return a > b ? -1 : 1
}

function compareActivityEventsDesc(a: TActivityEvent, b: TActivityEvent): number {
  return (
    b.blockTimestamp - a.blockTimestamp ||
    b.blockNumber - a.blockNumber ||
    b.logIndex - a.logIndex ||
    b.chainId - a.chainId ||
    compareStringDesc(a.transactionHash, b.transactionHash) ||
    compareStringDesc(a.id, b.id)
  )
}

function createScopes(scope: 'address' | 'tx'): TActivityScopes {
  return {
    address: scope === 'address',
    tx: scope === 'tx'
  }
}

function normalizeDepositEvent(event: DepositEvent, scope: 'address' | 'tx'): TActivityEvent {
  return {
    kind: 'deposit',
    id: event.id,
    chainId: event.chainId,
    vaultAddress: lowerCaseAddress(event.vaultAddress),
    familyVaultAddress: getFamilyVaultAddress(event.chainId, event.vaultAddress),
    isStakingVault: isStakingVault(event.chainId, event.vaultAddress),
    blockNumber: event.blockNumber,
    blockTimestamp: event.blockTimestamp,
    logIndex: event.logIndex,
    transactionHash: lowerCaseAddress(event.transactionHash),
    owner: lowerCaseAddress(event.owner),
    sender: lowerCaseAddress(event.sender),
    assets: BigInt(event.assets),
    shares: BigInt(event.shares),
    scopes: createScopes(scope)
  }
}

function normalizeWithdrawalEvent(event: WithdrawEvent, scope: 'address' | 'tx'): TActivityEvent {
  return {
    kind: 'withdrawal',
    id: event.id,
    chainId: event.chainId,
    vaultAddress: lowerCaseAddress(event.vaultAddress),
    familyVaultAddress: getFamilyVaultAddress(event.chainId, event.vaultAddress),
    isStakingVault: isStakingVault(event.chainId, event.vaultAddress),
    blockNumber: event.blockNumber,
    blockTimestamp: event.blockTimestamp,
    logIndex: event.logIndex,
    transactionHash: lowerCaseAddress(event.transactionHash),
    assets: BigInt(event.assets),
    shares: BigInt(event.shares),
    scopes: createScopes(scope)
  }
}

function normalizeTransferEvent(event: TransferEvent, scope: 'address' | 'tx'): TActivityEvent {
  return {
    kind: 'transfer',
    id: event.id,
    chainId: event.chainId,
    vaultAddress: lowerCaseAddress(event.vaultAddress),
    familyVaultAddress: getFamilyVaultAddress(event.chainId, event.vaultAddress),
    isStakingVault: isStakingVault(event.chainId, event.vaultAddress),
    blockNumber: event.blockNumber,
    blockTimestamp: event.blockTimestamp,
    logIndex: event.logIndex,
    transactionHash: lowerCaseAddress(event.transactionHash),
    sender: lowerCaseAddress(event.sender),
    receiver: lowerCaseAddress(event.receiver),
    shares: BigInt(event.value),
    scopes: createScopes(scope)
  }
}

function sortEventsDesc(events: TActivityEvent[]): TActivityEvent[] {
  return [...events].sort(compareActivityEventsDesc)
}

function toTxKey(event: TActivityEvent): string {
  return `${event.chainId}:${event.transactionHash}`
}

function getSelectedTransactionKeys(events: TActivityEvent[], limit: number): string[] {
  return events.reduce<string[]>((keys, event) => {
    const txKey = toTxKey(event)

    if (keys.length >= limit || keys.includes(txKey)) {
      return keys
    }

    keys.push(txKey)
    return keys
  }, [])
}

function buildTransactionHashesByChain(transactionKeys: string[]): Map<number, string[]> {
  return transactionKeys.reduce<Map<number, string[]>>((grouped, key) => {
    const [chainIdRaw, txHash] = key.split(':')
    const chainId = Number(chainIdRaw)

    if (!Number.isFinite(chainId) || !txHash) {
      return grouped
    }

    const existing = grouped.get(chainId) ?? []

    return existing.includes(txHash) ? grouped : new Map(grouped).set(chainId, [...existing, txHash])
  }, new Map<number, string[]>())
}

function emptyTransactionActivityEvents(): TransactionActivityEvents {
  return {
    deposits: [],
    withdrawals: [],
    transfers: []
  }
}

function normalizeActivityTimestamp(timestamp: number | null | undefined): number | null {
  return typeof timestamp === 'number' && Number.isInteger(timestamp) && timestamp >= 0 ? timestamp : null
}

function normalizeActivityFilters(filters: HoldingsActivityFilters): TNormalizedActivityFilters {
  const chainId =
    typeof filters.chainId === 'number' && Number.isInteger(filters.chainId) && filters.chainId > 0
      ? filters.chainId
      : null
  const startTimestamp = normalizeActivityTimestamp(filters.startTimestamp)
  const endTimestamp = normalizeActivityTimestamp(filters.endTimestamp)
  const hasInvertedRange = startTimestamp !== null && endTimestamp !== null && startTimestamp > endTimestamp

  return {
    type: filters.type ?? DEFAULT_ACTIVITY_FILTERS.type,
    chainId,
    startTimestamp: hasInvertedRange ? endTimestamp : startTimestamp,
    endTimestamp: hasInvertedRange ? startTimestamp : endTimestamp
  }
}

function hasActiveActivityFilters(filters: TNormalizedActivityFilters): boolean {
  return (
    filters.type !== 'all' ||
    filters.chainId !== null ||
    filters.startTimestamp !== null ||
    filters.endTimestamp !== null
  )
}

function mergeActivityEvents(events: TActivityEvent[]): TActivityEvent[] {
  return Array.from(
    events
      .reduce<Map<string, TActivityEvent>>((merged, event) => {
        const key = `${event.kind}:${event.id}`
        const existing = merged.get(key)

        if (!existing) {
          return new Map(merged).set(key, event)
        }

        return new Map(merged).set(key, {
          ...existing,
          scopes: {
            address: existing.scopes.address || event.scopes.address,
            tx: existing.scopes.tx || event.scopes.tx
          }
        })
      }, new Map<string, TActivityEvent>())
      .values()
  )
}

function scaleAmountByMatchedShares(totalAmount: bigint, totalShares: bigint, matchedShares: bigint): bigint {
  if (totalAmount <= ZERO || totalShares <= ZERO || matchedShares <= ZERO) {
    return ZERO
  }

  return (totalAmount * matchedShares) / totalShares
}

function getDepositWithdrawalSums(
  events: TActivityEvent[],
  predicate: (event: Extract<TActivityEvent, { kind: 'deposit' | 'withdrawal' }>) => boolean
): TDepositWithdrawalSums {
  return events.reduce<TDepositWithdrawalSums>(
    (totals, event) => {
      if ((event.kind !== 'deposit' && event.kind !== 'withdrawal') || !predicate(event)) {
        return totals
      }

      return {
        assets: totals.assets + event.assets,
        shares: totals.shares + event.shares,
        latestEvent:
          totals.latestEvent === null || compareActivityEventsDesc(event, totals.latestEvent) < 0
            ? event
            : totals.latestEvent
      }
    },
    {
      assets: ZERO,
      shares: ZERO,
      latestEvent: null
    }
  )
}

function getTransferShareSum(
  events: TActivityEvent[],
  predicate: (event: Extract<TActivityEvent, { kind: 'transfer' }>) => boolean
): bigint {
  return events.reduce((total, event) => {
    if (event.kind !== 'transfer' || !predicate(event)) {
      return total
    }

    return total + event.shares
  }, ZERO)
}

function createResolvedActivityEvent(args: {
  action: HoldingsActivityAction
  event: TActivityEvent
  assetAmount: bigint
  shareAmount: bigint
  transferDirection?: 'in' | 'out' | null
  usesRouter?: boolean
}): TResolvedActivityEvent {
  return {
    chainId: args.event.chainId,
    txHash: args.event.transactionHash,
    timestamp: args.event.blockTimestamp,
    blockNumber: args.event.blockNumber,
    logIndex: args.event.logIndex,
    vaultAddress: args.event.vaultAddress,
    familyVaultAddress: args.event.familyVaultAddress,
    action: args.action,
    displayType: null,
    transferDirection: args.transferDirection ?? null,
    assets: args.assetAmount,
    shares: args.shareAmount,
    owner: args.event.kind === 'deposit' ? args.event.owner : null,
    sender: args.event.kind === 'deposit' ? args.event.sender : null,
    inputAsset: null,
    outputAsset: null,
    usesRouter: args.usesRouter ?? false
  }
}

function createTransferActivityEvents(events: TActivityEvent[], userAddress: string): TResolvedActivityEvent[] {
  const normalizedUserAddress = lowerCaseAddress(userAddress)

  return events
    .filter(
      (event): event is Extract<TActivityEvent, { kind: 'transfer' }> =>
        event.kind === 'transfer' &&
        event.scopes.address &&
        event.shares > ZERO &&
        (event.receiver === normalizedUserAddress || event.sender === normalizedUserAddress)
    )
    .map((event) =>
      createResolvedActivityEvent({
        action: 'transfer',
        event,
        assetAmount: ZERO,
        shareAmount: event.shares,
        transferDirection: event.receiver === normalizedUserAddress ? 'in' : 'out'
      })
    )
}

function classifyTxFamilyEvents(events: TActivityEvent[], userAddress: string): TResolvedActivityEvent[] {
  const normalizedUserAddress = lowerCaseAddress(userAddress)
  const directDeposits = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'deposit' && !event.isStakingVault && event.scopes.address
  )
  const directWithdrawals = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'withdrawal' && !event.isStakingVault && event.scopes.address
  )
  const directStakes = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'deposit' && event.isStakingVault && event.scopes.address
  )
  const directUnstakes = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'withdrawal' && event.isStakingVault && event.scopes.address
  )
  const txDeposits = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'deposit' && !event.isStakingVault && event.scopes.tx
  )
  const txWithdrawals = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'withdrawal' && !event.isStakingVault && event.scopes.tx
  )
  const txStakes = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'deposit' && event.isStakingVault && event.scopes.tx
  )
  const txUnstakes = getDepositWithdrawalSums(
    events,
    (event) => event.kind === 'withdrawal' && event.isStakingVault && event.scopes.tx
  )
  const addressTransferInUnderlyingShares = getTransferShareSum(
    events,
    (event) => !event.isStakingVault && event.scopes.address && event.receiver === normalizedUserAddress
  )
  const addressTransferOutUnderlyingShares = getTransferShareSum(
    events,
    (event) => !event.isStakingVault && event.scopes.address && event.sender === normalizedUserAddress
  )

  const classifiedEvents = [
    directDeposits.latestEvent && directDeposits.shares > ZERO
      ? createResolvedActivityEvent({
          action: 'deposit',
          event: directDeposits.latestEvent,
          assetAmount: directDeposits.assets,
          shareAmount: directDeposits.shares
        })
      : txDeposits.latestEvent && txDeposits.shares > ZERO && addressTransferInUnderlyingShares > ZERO
        ? (() => {
            const matchedDepositShares = minBigInt(txDeposits.shares, addressTransferInUnderlyingShares)

            return matchedDepositShares > ZERO
              ? createResolvedActivityEvent({
                  action: 'deposit',
                  event: txDeposits.latestEvent,
                  assetAmount: scaleAmountByMatchedShares(txDeposits.assets, txDeposits.shares, matchedDepositShares),
                  shareAmount: matchedDepositShares,
                  usesRouter: true
                })
              : null
          })()
        : null,
    directWithdrawals.latestEvent && directWithdrawals.shares > ZERO
      ? createResolvedActivityEvent({
          action: 'withdraw',
          event: directWithdrawals.latestEvent,
          assetAmount: directWithdrawals.assets,
          shareAmount: directWithdrawals.shares
        })
      : txWithdrawals.latestEvent && txWithdrawals.shares > ZERO && addressTransferOutUnderlyingShares > ZERO
        ? (() => {
            const matchedWithdrawalShares = minBigInt(txWithdrawals.shares, addressTransferOutUnderlyingShares)

            return matchedWithdrawalShares > ZERO
              ? createResolvedActivityEvent({
                  action: 'withdraw',
                  event: txWithdrawals.latestEvent,
                  assetAmount: scaleAmountByMatchedShares(
                    txWithdrawals.assets,
                    txWithdrawals.shares,
                    matchedWithdrawalShares
                  ),
                  shareAmount: matchedWithdrawalShares,
                  usesRouter: true
                })
              : null
          })()
        : null,
    directStakes.latestEvent && directStakes.assets > ZERO
      ? createResolvedActivityEvent({
          action: 'stake',
          event: directStakes.latestEvent,
          assetAmount: directStakes.assets,
          shareAmount: directStakes.shares
        })
      : txStakes.latestEvent && txStakes.assets > ZERO && addressTransferOutUnderlyingShares > ZERO
        ? (() => {
            const matchedStakeAssets = minBigInt(txStakes.assets, addressTransferOutUnderlyingShares)

            return matchedStakeAssets > ZERO
              ? createResolvedActivityEvent({
                  action: 'stake',
                  event: txStakes.latestEvent,
                  assetAmount: matchedStakeAssets,
                  shareAmount: scaleAmountByMatchedShares(txStakes.shares, txStakes.assets, matchedStakeAssets),
                  usesRouter: true
                })
              : null
          })()
        : null,
    directUnstakes.latestEvent && directUnstakes.assets > ZERO
      ? createResolvedActivityEvent({
          action: 'unstake',
          event: directUnstakes.latestEvent,
          assetAmount: directUnstakes.assets,
          shareAmount: directUnstakes.shares
        })
      : txUnstakes.latestEvent && txUnstakes.assets > ZERO && addressTransferInUnderlyingShares > ZERO
        ? (() => {
            const matchedUnstakeAssets = minBigInt(txUnstakes.assets, addressTransferInUnderlyingShares)

            return matchedUnstakeAssets > ZERO
              ? createResolvedActivityEvent({
                  action: 'unstake',
                  event: txUnstakes.latestEvent,
                  assetAmount: matchedUnstakeAssets,
                  shareAmount: scaleAmountByMatchedShares(txUnstakes.shares, txUnstakes.assets, matchedUnstakeAssets),
                  usesRouter: true
                })
              : null
          })()
        : null
  ].filter((event): event is TResolvedActivityEvent => event !== null)

  return classifiedEvents.length > 0 ? classifiedEvents : createTransferActivityEvents(events, userAddress)
}

function classifyActivityEvents(events: TActivityEvent[], userAddress: string): TResolvedActivityEvent[] {
  return Array.from(
    events.reduce<Map<string, TActivityEvent[]>>((grouped, event) => {
      const key = `${toTxKey(event)}:${event.familyVaultAddress}`
      const existing = grouped.get(key) ?? []
      return new Map(grouped).set(key, [...existing, event])
    }, new Map<string, TActivityEvent[]>())
  )
    .flatMap(([, txFamilyEvents]) => classifyTxFamilyEvents(txFamilyEvents, userAddress))
    .sort((a, b) => b.timestamp - a.timestamp || b.blockNumber - a.blockNumber || b.logIndex - a.logIndex)
}

function isCompatibleAssetVaultFallbackTransfer(args: {
  highLevelEvent: TResolvedActivityEvent
  transferEvent: TResolvedActivityEvent
}): boolean {
  if (
    args.transferEvent.action !== 'transfer' ||
    args.transferEvent.transferDirection === null ||
    args.highLevelEvent.chainId !== args.transferEvent.chainId ||
    args.highLevelEvent.txHash !== args.transferEvent.txHash
  ) {
    return false
  }

  const isCompatiblePair = isKnownCompatibleAssetVaultRollover(
    args.highLevelEvent.chainId,
    args.highLevelEvent.familyVaultAddress,
    args.transferEvent.familyVaultAddress
  )

  if (!isCompatiblePair || args.highLevelEvent.assets !== args.transferEvent.shares) {
    return false
  }

  return (
    (args.highLevelEvent.action === 'withdraw' && args.transferEvent.transferDirection === 'in') ||
    (args.highLevelEvent.action === 'deposit' && args.transferEvent.transferDirection === 'out')
  )
}

function suppressCompatibleAssetVaultFallbackTransfers(events: TResolvedActivityEvent[]): TResolvedActivityEvent[] {
  const highLevelEvents = events.filter((event) => event.action !== 'transfer')

  if (highLevelEvents.length === 0) {
    return events
  }

  return events.filter(
    (event) =>
      !highLevelEvents.some((highLevelEvent) =>
        isCompatibleAssetVaultFallbackTransfer({
          highLevelEvent,
          transferEvent: event
        })
      )
  )
}

function createSwapActivityEvent(args: {
  sourceEvent: TResolvedActivityEvent
  destinationEvent: TResolvedActivityEvent
}): TResolvedActivityEvent {
  return {
    ...args.destinationEvent,
    action: 'swap',
    displayType: null,
    transferDirection: null,
    assets: ZERO,
    inputAsset: {
      tokenAddress: args.sourceEvent.vaultAddress,
      tokenSymbol: null,
      amount: args.sourceEvent.shares.toString(),
      amountFormatted: null
    },
    outputAsset: null,
    usesRouter: true
  }
}

function isSwapSourceEvent(event: TResolvedActivityEvent): boolean {
  return event.action === 'withdraw' && event.shares > ZERO
}

function isSwapDestinationEvent(event: TResolvedActivityEvent): boolean {
  return event.action === 'deposit' && event.shares > ZERO
}

function collapseRouterVaultSwaps(events: TResolvedActivityEvent[]): TResolvedActivityEvent[] {
  const swapsByTransactionKey = new Map(
    Array.from(
      events.reduce<Map<string, TResolvedActivityEvent[]>>((grouped, event) => {
        const existing = grouped.get(toResolvedTxKey(event)) ?? []
        return new Map(grouped).set(toResolvedTxKey(event), [...existing, event])
      }, new Map<string, TResolvedActivityEvent[]>())
    )
      .map(([txKey, txEvents]) => {
        const sourceEvents = txEvents.filter(isSwapSourceEvent)
        const destinationEvents = txEvents.filter(isSwapDestinationEvent)
        const sourceEvent = sourceEvents.length === 1 ? sourceEvents[0] : null
        const destinationEvent = destinationEvents.length === 1 ? destinationEvents[0] : null

        return sourceEvent && destinationEvent && sourceEvent.vaultAddress !== destinationEvent.vaultAddress
          ? ([
              txKey,
              {
                sourceEvent,
                destinationEvent,
                swapEvent: createSwapActivityEvent({ sourceEvent, destinationEvent })
              }
            ] as const)
          : null
      })
      .filter(
        (
          entry
        ): entry is readonly [
          string,
          {
            sourceEvent: TResolvedActivityEvent
            destinationEvent: TResolvedActivityEvent
            swapEvent: TResolvedActivityEvent
          }
        ] => entry !== null
      )
  )

  if (swapsByTransactionKey.size === 0) {
    return events
  }

  const emittedSwapTransactionKeys = new Set<string>()

  return events.flatMap((event) => {
    const txKey = toResolvedTxKey(event)
    const swap = swapsByTransactionKey.get(txKey)

    if (!swap) {
      return [event]
    }

    if (event === swap.sourceEvent || event === swap.destinationEvent) {
      if (emittedSwapTransactionKeys.has(txKey)) {
        return []
      }

      emittedSwapTransactionKeys.add(txKey)
      return [swap.swapEvent]
    }

    return [event]
  })
}

function toResolvedTxKey(event: TResolvedActivityEvent): string {
  return `${event.chainId}:${event.txHash}`
}

async function loadRecentActivityWindowAttempt(
  userAddress: string,
  targetTransactionCount: number,
  limitPerSource: number,
  attempt: number,
  maxTimestamp?: number
): Promise<TRecentActivityWindow> {
  const recentEvents =
    maxTimestamp === undefined
      ? await fetchRecentAddressScopedActivityEvents(userAddress, limitPerSource)
      : await fetchRecentAddressScopedActivityEvents(userAddress, limitPerSource, maxTimestamp)
  const candidateEvents = sortEventsDesc([
    ...recentEvents.deposits.map((event) => normalizeDepositEvent(event, 'address')),
    ...recentEvents.withdrawals.map((event) => normalizeWithdrawalEvent(event, 'address')),
    ...recentEvents.transfersIn.map((event) => normalizeTransferEvent(event, 'address')),
    ...recentEvents.transfersOut.map((event) => normalizeTransferEvent(event, 'address'))
  ])
  const hasPotentialMore =
    recentEvents.hasMoreDeposits ||
    recentEvents.hasMoreWithdrawals ||
    recentEvents.hasMoreTransfersIn ||
    recentEvents.hasMoreTransfersOut

  return getSelectedTransactionKeys(candidateEvents, targetTransactionCount).length >= targetTransactionCount ||
    !hasPotentialMore ||
    limitPerSource >= MAX_RECENT_ACTIVITY_EVENTS_PER_SOURCE ||
    attempt >= MAX_RECENT_ACTIVITY_WINDOW_ATTEMPTS
    ? {
        candidateEvents,
        hasPotentialMore
      }
    : loadRecentActivityWindowAttempt(
        userAddress,
        targetTransactionCount,
        Math.min(limitPerSource * 2, MAX_RECENT_ACTIVITY_EVENTS_PER_SOURCE),
        attempt + 1,
        maxTimestamp
      )
}

async function loadRecentActivityWindow(
  userAddress: string,
  targetTransactionCount: number,
  maxTimestamp?: number
): Promise<TRecentActivityWindow> {
  return loadRecentActivityWindowAttempt(
    userAddress,
    targetTransactionCount,
    Math.min(
      Math.max(
        targetTransactionCount * RECENT_ACTIVITY_EVENTS_PER_TRANSACTION_TARGET,
        MIN_RECENT_ACTIVITY_EVENTS_PER_SOURCE
      ),
      MAX_RECENT_ACTIVITY_EVENTS_PER_SOURCE
    ),
    0,
    maxTimestamp
  )
}

function normalizeTransactionActivityEvents(transactionEvents: TransactionActivityEvents): TActivityEvent[] {
  return [
    ...transactionEvents.deposits.map((event) => normalizeDepositEvent(event, 'tx')),
    ...transactionEvents.withdrawals.map((event) => normalizeWithdrawalEvent(event, 'tx')),
    ...transactionEvents.transfers.map((event) => normalizeTransferEvent(event, 'tx'))
  ]
}

function selectYcrvZapTransferDisplayEvent(events: TResolvedActivityEvent[]): TResolvedActivityEvent | null {
  const incomingTransfers = events
    .filter((event) => event.action === 'transfer' && event.transferDirection === 'in')
    .sort((a, b) => b.logIndex - a.logIndex)
  const outgoingTransfers = events
    .filter((event) => event.action === 'transfer' && event.transferDirection === 'out')
    .sort((a, b) => b.logIndex - a.logIndex)

  return incomingTransfers[0] ?? outgoingTransfers[0] ?? null
}

async function enrichYcrvZapTransferEvents(
  events: TResolvedActivityEvent[],
  userAddress: string
): Promise<TResolvedActivityEvent[]> {
  const highLevelTransactionKeys = new Set(
    events.filter((event) => event.action !== 'transfer').map((event) => toResolvedTxKey(event))
  )
  const transferEventsByTransactionKey = events.reduce<Map<string, TResolvedActivityEvent[]>>((grouped, event) => {
    if (event.action !== 'transfer' || highLevelTransactionKeys.has(toResolvedTxKey(event))) {
      return grouped
    }

    const txKey = toResolvedTxKey(event)
    const existing = grouped.get(txKey) ?? []
    return new Map(grouped).set(txKey, [...existing, event])
  }, new Map<string, TResolvedActivityEvent[]>())

  if (transferEventsByTransactionKey.size === 0) {
    return events
  }

  const ycrvZapEventEntries = (
    await Promise.all(
      Array.from(transferEventsByTransactionKey.entries()).map(
        async ([txKey, txEvents]): Promise<TResolvedActivityEntry | null> => {
          const representativeEvent = txEvents[0]

          if (!representativeEvent) {
            return null
          }

          const zapAssets = await fetchYcrvZapInputAssetForActivity({
            chainId: representativeEvent.chainId,
            transactionHash: representativeEvent.txHash,
            userAddress,
            excludedTokenAddresses: Array.from(
              new Set(txEvents.flatMap((event) => [event.vaultAddress, event.familyVaultAddress]).map(lowerCaseAddress))
            )
          })
          const displayEvent = zapAssets ? selectYcrvZapTransferDisplayEvent(txEvents) : null

          if (!displayEvent || !zapAssets) {
            return null
          }

          return [
            txKey,
            {
              ...displayEvent,
              action: zapAssets.outputKind === 'stake' ? 'stake' : displayEvent.action,
              transferDirection: zapAssets.outputKind === 'stake' ? null : displayEvent.transferDirection,
              inputAsset: zapAssets.inputAsset,
              outputAsset: zapAssets.outputAsset
            }
          ] as const
        }
      )
    )
  ).filter((entry): entry is TResolvedActivityEntry => entry !== null)
  const ycrvZapEventsByTransactionKey = new Map(ycrvZapEventEntries)

  if (ycrvZapEventsByTransactionKey.size === 0) {
    return events
  }

  const emittedYcrvZapTransactionKeys = new Set<string>()

  return events.flatMap((event) => {
    const txKey = toResolvedTxKey(event)
    const ycrvZapEvent = ycrvZapEventsByTransactionKey.get(txKey)

    if (!ycrvZapEvent) {
      return [event]
    }

    if (event.action !== 'transfer') {
      return [event]
    }

    if (emittedYcrvZapTransactionKeys.has(txKey)) {
      return []
    }

    emittedYcrvZapTransactionKeys.add(txKey)
    return [ycrvZapEvent]
  })
}

async function enrichDirectV2VaultTransferEvents(
  events: TResolvedActivityEvent[],
  userAddress: string
): Promise<TResolvedActivityEvent[]> {
  const transferEvents = events.filter(
    (event) =>
      event.action === 'transfer' &&
      event.transferDirection !== null &&
      event.assets === ZERO &&
      event.shares > ZERO &&
      event.vaultAddress === event.familyVaultAddress
  )

  if (transferEvents.length === 0) {
    return events
  }

  const directActionEntries = (
    await Promise.all(
      transferEvents.map(async (event): Promise<TDirectV2VaultActionEntry | null> => {
        const directAction = await fetchDirectV2VaultActionForActivity({
          chainId: event.chainId,
          transactionHash: event.txHash,
          userAddress,
          vaultAddress: event.vaultAddress,
          transferDirection: event.transferDirection as 'in' | 'out'
        })

        return directAction
          ? ([
              `${toResolvedTxKey(event)}:${event.vaultAddress}:${event.transferDirection}:${event.logIndex}`,
              directAction
            ] as const)
          : null
      })
    )
  ).filter((entry): entry is TDirectV2VaultActionEntry => entry !== null)
  const directActionsByEventKey = new Map(directActionEntries)

  return directActionsByEventKey.size === 0
    ? events
    : events.map((event) => {
        const directAction = directActionsByEventKey.get(
          `${toResolvedTxKey(event)}:${event.vaultAddress}:${event.transferDirection}:${event.logIndex}`
        )

        return directAction
          ? {
              ...event,
              action: directAction.action,
              transferDirection: null,
              assets: directAction.assetAmount
            }
          : event
      })
}

async function enrichZapperV2TransferEvents(
  events: TResolvedActivityEvent[],
  userAddress: string
): Promise<TResolvedActivityEvent[]> {
  const transferEvents = events.filter(
    (event) =>
      event.action === 'transfer' && event.transferDirection !== null && event.assets === ZERO && event.shares > ZERO
  )

  if (transferEvents.length === 0) {
    return events
  }

  const zapEntries = (
    await Promise.all(
      transferEvents.map(async (event): Promise<TZapperV2ZapEntry | null> => {
        const zap =
          event.transferDirection === 'in'
            ? await fetchZapperV2ZapForActivity({
                chainId: event.chainId,
                transactionHash: event.txHash,
                userAddress,
                vaultAddress: event.vaultAddress,
                shareAmount: event.shares,
                excludedTokenAddresses: [event.vaultAddress, event.familyVaultAddress]
              })
            : await fetchZapperV2ZapOutForActivity({
                chainId: event.chainId,
                transactionHash: event.txHash,
                userAddress,
                vaultAddress: event.vaultAddress,
                shareAmount: event.shares
              })

        return zap
          ? ([
              `${toResolvedTxKey(event)}:${event.vaultAddress}:${event.transferDirection}:${event.logIndex}`,
              zap
            ] as const)
          : null
      })
    )
  ).filter((entry): entry is TZapperV2ZapEntry => entry !== null)
  const zapsByEventKey = new Map(zapEntries)

  return zapsByEventKey.size === 0
    ? events
    : events.map((event) => {
        const zap = zapsByEventKey.get(
          `${toResolvedTxKey(event)}:${event.vaultAddress}:${event.transferDirection}:${event.logIndex}`
        )

        if (!zap) {
          return event
        }

        return event.transferDirection === 'out'
          ? {
              ...event,
              action: 'withdraw',
              displayType: 'zap',
              transferDirection: null,
              assets: zap.assetAmount,
              outputAsset: 'outputAsset' in zap ? zap.outputAsset : null
            }
          : {
              ...event,
              action: 'deposit',
              displayType: 'zap',
              transferDirection: null,
              assets: zap.assetAmount,
              inputAsset: 'inputAsset' in zap ? zap.inputAsset : null
            }
      })
}

async function enrichRewardClaimTransferEvents(events: TResolvedActivityEvent[]): Promise<TResolvedActivityEvent[]> {
  const transferEventsByTransactionKey = events.reduce<Map<string, TResolvedActivityEvent[]>>((grouped, event) => {
    if (event.action !== 'transfer') {
      return grouped
    }

    const txKey = toResolvedTxKey(event)
    const existing = grouped.get(txKey) ?? []
    return new Map(grouped).set(txKey, [...existing, event])
  }, new Map<string, TResolvedActivityEvent[]>())

  if (transferEventsByTransactionKey.size === 0) {
    return events
  }

  const rewardClaimTransactionKeys = new Set(
    (
      await Promise.all(
        Array.from(transferEventsByTransactionKey.entries()).map(async ([txKey, txEvents]) => {
          const representativeEvent = txEvents[0]

          if (!representativeEvent) {
            return null
          }

          const isRewardClaim = await fetchIsRewardClaimForActivity({
            chainId: representativeEvent.chainId,
            transactionHash: representativeEvent.txHash
          })

          return isRewardClaim ? txKey : null
        })
      )
    ).filter((txKey): txKey is string => txKey !== null)
  )

  return rewardClaimTransactionKeys.size === 0
    ? events
    : events.map((event) =>
        event.action === 'transfer' && rewardClaimTransactionKeys.has(toResolvedTxKey(event))
          ? { ...event, displayType: 'reward_claim' }
          : event
      )
}

function shouldFetchInputAsset(event: TResolvedActivityEvent, userAddress: string): boolean {
  const normalizedUserAddress = lowerCaseAddress(userAddress)

  return (
    event.action === 'deposit' &&
    event.owner === normalizedUserAddress &&
    event.sender !== null &&
    event.sender !== event.owner
  )
}

function shouldFetchOutputAsset(event: TResolvedActivityEvent): boolean {
  return event.usesRouter && (event.action === 'withdraw' || event.action === 'unstake')
}

async function enrichActivityInputAssets(
  events: TResolvedActivityEvent[],
  userAddress: string,
  metadata: Map<string, VaultMetadata>
): Promise<TResolvedActivityEvent[]> {
  return Promise.all(
    events.map(async (event) => {
      const shouldFetchInput = shouldFetchInputAsset(event, userAddress)
      const shouldFetchOutput = shouldFetchOutputAsset(event)

      if (!shouldFetchInput && !shouldFetchOutput) {
        return event
      }

      const eventMetadata = metadata.get(toVaultKey(event.chainId, event.vaultAddress)) ?? null
      const excludedTokenAddresses = [
        event.vaultAddress,
        event.familyVaultAddress,
        ...(eventMetadata ? [eventMetadata.token.address] : [])
      ]
      const [inputAsset, outputAsset] = await Promise.all([
        shouldFetchInput
          ? fetchRouterInputAssetForActivity({
              chainId: event.chainId,
              transactionHash: event.txHash,
              userAddress,
              excludedTokenAddresses
            })
          : Promise.resolve(null),
        shouldFetchOutput
          ? fetchRouterOutputAssetForActivity({
              chainId: event.chainId,
              transactionHash: event.txHash,
              userAddress,
              excludedTokenAddresses
            })
          : Promise.resolve(null)
      ])

      return inputAsset || outputAsset ? { ...event, inputAsset, outputAsset } : event
    })
  )
}

function matchesActivityFilters(event: TResolvedActivityEvent, filters: TNormalizedActivityFilters): boolean {
  if (filters.type !== 'all' && event.action !== filters.type) {
    return false
  }

  if (filters.chainId !== null && event.chainId !== filters.chainId) {
    return false
  }

  if (filters.startTimestamp !== null && event.timestamp < filters.startTimestamp) {
    return false
  }

  if (filters.endTimestamp !== null && event.timestamp > filters.endTimestamp) {
    return false
  }

  return true
}

function matchesCoarseActivityFilters(event: TActivityEvent, filters: TNormalizedActivityFilters): boolean {
  if (filters.chainId !== null && event.chainId !== filters.chainId) {
    return false
  }

  if (filters.startTimestamp !== null && event.blockTimestamp < filters.startTimestamp) {
    return false
  }

  if (filters.endTimestamp !== null && event.blockTimestamp > filters.endTimestamp) {
    return false
  }

  return true
}

async function classifyActivityForTransactionKeys(
  userAddress: string,
  candidateEvents: TActivityEvent[],
  transactionKeys: string[]
): Promise<TResolvedActivityEvent[]> {
  const selectedTransactionKeySet = new Set(transactionKeys)
  const selectedAddressEvents = candidateEvents.filter((event) => selectedTransactionKeySet.has(toTxKey(event)))
  const transactionEvents =
    transactionKeys.length > 0
      ? await fetchActivityEventsByTransactionHashes(buildTransactionHashesByChain(transactionKeys))
      : emptyTransactionActivityEvents()
  const selectedEvents = mergeActivityEvents([
    ...selectedAddressEvents,
    ...normalizeTransactionActivityEvents(transactionEvents)
  ])
  const classifiedEvents = suppressCompatibleAssetVaultFallbackTransfers(
    classifyActivityEvents(selectedEvents, userAddress)
  )
  const directV2EnrichedEvents = await enrichDirectV2VaultTransferEvents(classifiedEvents, userAddress)
  const zapperV2EnrichedEvents = await enrichZapperV2TransferEvents(directV2EnrichedEvents, userAddress)
  const ycrvZapEnrichedEvents = await enrichYcrvZapTransferEvents(zapperV2EnrichedEvents, userAddress)
  const swapEnrichedEvents = collapseRouterVaultSwaps(ycrvZapEnrichedEvents)

  return enrichRewardClaimTransferEvents(swapEnrichedEvents)
}

// Frozen exports have the indexed transaction context and can classify it without upstream requests.
export function classifyIndexedRecapActivity(userAddress: string, events: TActivityEvent[]): TResolvedActivityEvent[] {
  return collapseRouterVaultSwaps(
    suppressCompatibleAssetVaultFallbackTransfers(classifyActivityEvents(events, userAddress))
  )
}

// Use the same transaction context and receipt classification as portfolio activity,
// in bounded batches even when the recap spans a full year.
export async function classifyRecapActivity(userAddress: string, candidates: TActivityEvent[]) {
  const keys = [...new Set(candidates.map(toTxKey))]
  const result: TResolvedActivityEvent[] = []
  for (let start = 0; start < keys.length; start += 32) {
    result.push(...(await classifyActivityForTransactionKeys(userAddress, candidates, keys.slice(start, start + 32))))
  }
  return result
}

function getVaultIdentifiers(events: TResolvedActivityEvent[]): Array<{ chainId: number; vaultAddress: string }> {
  return events
    .flatMap((event) => [
      { chainId: event.chainId, vaultAddress: event.vaultAddress },
      ...(event.action === 'swap' && event.inputAsset
        ? [{ chainId: event.chainId, vaultAddress: event.inputAsset.tokenAddress }]
        : [])
    ])
    .reduce<Array<{ chainId: number; vaultAddress: string }>>((identifiers, identifier) => {
      const alreadyIncluded = identifiers.some(
        (existing) => existing.chainId === identifier.chainId && existing.vaultAddress === identifier.vaultAddress
      )

      if (!alreadyIncluded) {
        identifiers.push(identifier)
      }

      return identifiers
    }, [])
}

function filterVisibleActivityEvents(
  events: TResolvedActivityEvent[],
  metadata: Map<string, VaultMetadata>
): TResolvedActivityEvent[] {
  return events.filter((event) => !metadata.get(toVaultKey(event.chainId, event.vaultAddress))?.isHidden)
}

function toHoldingsActivityEntry(
  event: TResolvedActivityEvent,
  metadata: Map<string, VaultMetadata>
): HoldingsActivityEntry {
  const eventMetadata = metadata.get(toVaultKey(event.chainId, event.vaultAddress)) ?? null
  const inputVaultMetadata =
    event.inputAsset && event.action === 'swap'
      ? (metadata.get(toVaultKey(event.chainId, event.inputAsset.tokenAddress)) ?? null)
      : null
  const inputTokenSymbol = event.inputAsset?.tokenSymbol ?? null
  const inputTokenAmountFormatted =
    inputVaultMetadata && event.inputAsset
      ? formatAmount(BigInt(event.inputAsset.amount), inputVaultMetadata.decimals)
      : (event.inputAsset?.amountFormatted ?? null)

  return {
    chainId: event.chainId,
    txHash: event.txHash,
    timestamp: event.timestamp,
    action: event.action,
    ...(event.displayType ? { displayType: event.displayType } : {}),
    transferDirection: event.transferDirection,
    vaultAddress: event.vaultAddress,
    familyVaultAddress: event.familyVaultAddress,
    assetSymbol: eventMetadata?.token.symbol ?? null,
    assetAmount: event.assets.toString(),
    assetAmountFormatted:
      event.action === 'transfer' || event.action === 'swap' || event.outputAsset || !eventMetadata
        ? null
        : formatAmount(event.assets, eventMetadata.token.decimals),
    inputTokenAddress: event.inputAsset?.tokenAddress ?? null,
    inputTokenSymbol,
    inputTokenAmount: event.inputAsset?.amount ?? null,
    inputTokenAmountFormatted,
    outputTokenAddress: event.outputAsset?.tokenAddress ?? null,
    outputTokenSymbol: event.outputAsset?.tokenSymbol ?? null,
    outputTokenAmount: event.outputAsset?.amount ?? null,
    outputTokenAmountFormatted: event.outputAsset?.amountFormatted ?? null,
    shareAmount: event.shares.toString(),
    shareAmountFormatted: eventMetadata ? formatAmount(event.shares, eventMetadata.decimals) : null,
    status: eventMetadata ? 'ok' : 'missing_metadata'
  }
}

async function buildActivityEntries(
  userAddress: string,
  events: TResolvedActivityEvent[]
): Promise<{ entries: HoldingsActivityEntry[]; metadata: Map<string, VaultMetadata> }> {
  const vaultIdentifiers = getVaultIdentifiers(events)
  const metadata = vaultIdentifiers.length > 0 ? await fetchMultipleVaultsMetadata(vaultIdentifiers) : new Map()
  const visibleEvents = filterVisibleActivityEvents(events, metadata)
  const enrichedEvents = await enrichActivityInputAssets(visibleEvents, userAddress, metadata)

  return {
    entries: enrichedEvents.map((event) => toHoldingsActivityEntry(event, metadata)),
    metadata
  }
}

async function getUnfilteredHoldingsActivity(
  userAddress: string,
  boundedLimit: number,
  boundedOffset: number
): Promise<Pick<HoldingsActivityResponse, 'entries' | 'pageInfo'>> {
  const targetTransactionCount = boundedOffset + boundedLimit + 1
  const { candidateEvents, hasPotentialMore } = await loadRecentActivityWindow(userAddress, targetTransactionCount)
  const selectedTransactionKeys = getSelectedTransactionKeys(candidateEvents, targetTransactionCount)
  const pageTransactionKeys = selectedTransactionKeys.slice(boundedOffset, boundedOffset + boundedLimit)
  const classifiedEvents = await classifyActivityForTransactionKeys(userAddress, candidateEvents, pageTransactionKeys)
  const { entries } = await buildActivityEntries(userAddress, classifiedEvents)
  const hasMore =
    selectedTransactionKeys.length > boundedOffset + boundedLimit ||
    (pageTransactionKeys.length === boundedLimit &&
      selectedTransactionKeys.length < targetTransactionCount &&
      hasPotentialMore)

  return {
    entries,
    pageInfo: {
      hasMore,
      nextOffset: hasMore ? boundedOffset + boundedLimit : null
    }
  }
}

async function getFilteredHoldingsActivity(
  userAddress: string,
  boundedLimit: number,
  boundedOffset: number,
  filters: TNormalizedActivityFilters
): Promise<Pick<HoldingsActivityResponse, 'entries' | 'pageInfo'>> {
  const requestedEntryCount = boundedOffset + boundedLimit + 1
  let targetTransactionCount = Math.min(
    Math.max(requestedEntryCount * RECENT_ACTIVITY_EVENTS_PER_TRANSACTION_TARGET, 20),
    MAX_FILTERED_ACTIVITY_TRANSACTIONS
  )
  let attempt = 0
  let filteredEvents: TResolvedActivityEvent[] = []
  let metadata = new Map<string, VaultMetadata>()
  let hasUnscannedTransactions = false
  const maxTimestamp = filters.endTimestamp ?? undefined

  while (attempt < MAX_FILTERED_ACTIVITY_ATTEMPTS) {
    const { candidateEvents, hasPotentialMore } = await loadRecentActivityWindow(
      userAddress,
      targetTransactionCount,
      maxTimestamp
    )
    const filteredCandidateEvents = candidateEvents.filter((event) => matchesCoarseActivityFilters(event, filters))
    const selectedTransactionKeys = getSelectedTransactionKeys(filteredCandidateEvents, targetTransactionCount)
    const classifiedEvents = await classifyActivityForTransactionKeys(
      userAddress,
      candidateEvents,
      selectedTransactionKeys
    )
    const matchingEvents = classifiedEvents.filter((event) => matchesActivityFilters(event, filters))
    const vaultIdentifiers = getVaultIdentifiers(matchingEvents)
    metadata = vaultIdentifiers.length > 0 ? await fetchMultipleVaultsMetadata(vaultIdentifiers) : new Map()
    filteredEvents = filterVisibleActivityEvents(matchingEvents, metadata)
    hasUnscannedTransactions = hasPotentialMore

    if (
      filteredEvents.length >= requestedEntryCount ||
      !hasUnscannedTransactions ||
      targetTransactionCount >= MAX_FILTERED_ACTIVITY_TRANSACTIONS
    ) {
      break
    }

    targetTransactionCount = Math.min(targetTransactionCount * 2, MAX_FILTERED_ACTIVITY_TRANSACTIONS)
    attempt += 1
  }

  const pageEvents = filteredEvents.slice(boundedOffset, boundedOffset + boundedLimit)
  const enrichedEvents = await enrichActivityInputAssets(pageEvents, userAddress, metadata)
  const entries = enrichedEvents.map((event) => toHoldingsActivityEntry(event, metadata))
  const hasMore =
    filteredEvents.length > boundedOffset + boundedLimit ||
    (pageEvents.length === boundedLimit && hasUnscannedTransactions)

  return {
    entries,
    pageInfo: {
      hasMore,
      nextOffset: hasMore ? boundedOffset + boundedLimit : null
    }
  }
}

export async function getHoldingsActivity(
  userAddress: string,
  limit = 10,
  offset = 0,
  filters: HoldingsActivityFilters = DEFAULT_ACTIVITY_FILTERS
): Promise<HoldingsActivityResponse> {
  const boundedLimit = Math.max(1, limit)
  const boundedOffset = Math.max(0, offset)
  const normalizedFilters = normalizeActivityFilters(filters)
  const activityPage = !hasActiveActivityFilters(normalizedFilters)
    ? await getUnfilteredHoldingsActivity(userAddress, boundedLimit, boundedOffset)
    : await getFilteredHoldingsActivity(userAddress, boundedLimit, boundedOffset, normalizedFilters)

  return {
    address: lowerCaseAddress(userAddress),
    version: 'all',
    limit: boundedLimit,
    offset: boundedOffset,
    pageInfo: activityPage.pageInfo,
    entries: activityPage.entries
  }
}
