import { localHourClock, parseWrapped } from '@yearn/wrapped-contract'
import { describe, expect, it, vi } from 'vitest'
import { getBundleGrowthIdentity } from '@/server/lib/holdings/services/bundleGrowthContext'
import { buildPositionTimelineIndex } from '@/server/lib/holdings/services/holdings'
import type { HoldingsPnLSimpleHistoryResponse } from '@/server/lib/holdings/services/pnlSimple'
import type { TRawPnlEvent } from '@/server/lib/holdings/services/pnlTypes'
import { buildWrappedReturn, getWrapped, getWrappedBundle } from '@/server/lib/holdings/services/wrapped'
import { getWrappedGovernance } from '@/server/lib/holdings/services/wrappedGovernance'
import { summarizeWrappedPositions } from '@/server/lib/holdings/services/wrappedPositions'
import type { TimelineEvent, VaultMetadata } from '@/server/lib/holdings/types'

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  history: vi.fn(),
  settledCutoff: Date.UTC(2026, 0, 3) / 1000 - 1,
  bundleContext: vi.fn(),
  bundlePortfolio: vi.fn(),
  vaultBalances: vi.fn(async () => [])
}))
vi.mock('@/server/lib/holdings/services/aggregator', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/lib/holdings/services/aggregator')>()),
  getSettledVaultBalances: mocks.vaultBalances
}))
vi.mock('@/server/lib/holdings/services/bundleGrowthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/lib/holdings/services/bundleGrowthContext')>()),
  loadBundleGrowthContext: mocks.bundleContext
}))
vi.mock('@/server/lib/holdings/services/pnlSimple', () => ({
  getHoldingsProtocolReturnHistory: mocks.history,
  getHoldingsProtocolReturnPortfolio: mocks.bundlePortfolio
}))
vi.mock('@/server/lib/holdings/services/settledHoldingsContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/lib/holdings/services/settledHoldingsContext')>()),
  getLatestSettledHoldingsDayTimestamp: () => mocks.settledCutoff,
  getSettledAddressScopedContext: mocks.context
}))
vi.mock('@/server/lib/holdings/services/wrappedBalanceActivity', () => ({
  getWrappedBalanceActivity: vi.fn(async () => [])
}))
vi.mock('@/server/lib/holdings/services/wrappedGovernance', () => ({
  getWrappedGovernance: vi.fn(async () => undefined)
}))
vi.mock('@/server/lib/holdings/services/wrappedVaultResults', () => ({
  getWrappedVaultResults: vi.fn(async () => undefined)
}))

const START = Date.UTC(2026, 0, 1) / 1000
const DAY = 86400
const VAULT = '0x1111111111111111111111111111111111111111'
const history = (indexes: Array<number | null>, complete = true): HoldingsPnLSimpleHistoryResponse => ({
  address: VAULT,
  version: 'all',
  timeframe: 'all',
  generatedAt: '2026-01-03T00:00:00.000Z',
  summary: {
    totalVaults: 1,
    completeVaults: complete ? 1 : 0,
    partialVaults: complete ? 0 : 1,
    recommendedGrowthDisplay: 'index',
    recommendedGrowthDisplayReason: 'mixed',
    openBaselineCompositionUsd: { stable: 0, ethFamily: 0, other: 0 },
    isComplete: complete
  },
  dataPoints: indexes.map((growthIndex, index) => ({
    date: new Date((START - 1 + index * DAY) * 1000).toISOString().slice(0, 10),
    timestamp: START - 1 + index * DAY,
    growthIndex,
    growthWeightUsd: 999_999,
    growthWeightEth: null,
    protocolReturnPct: 50,
    annualizedProtocolReturnPct: 200
  })),
  familySeries: []
})

describe('Wrapped calendar-year return', () => {
  it('rebases the existing index at Dec 31 and excludes pre-year gains', () => {
    const result = buildWrappedReturn(history([120, 123, 126]), START + 2 * DAY - 1)
    expect(result.pct).toBeCloseTo(5)
    expect(result.baselineDate).toBe('2025-12-31')
    expect(result.points.map((point) => point.value)).toEqual([102.49999999999999, 105])
  })
  it('preserves genuine zero and negative return', () => {
    expect(buildWrappedReturn(history([100, 100]), START + DAY - 1).pct).toBe(0)
    expect(buildWrappedReturn(history([100, 95]), START + DAY - 1).pct).toBeCloseTo(-5)
  })
  it('does not call missing coverage zero or annualize a partial series', () => {
    expect(buildWrappedReturn(history([100, null, 110]), START + 2 * DAY - 1).pct).toBeNull()
    expect(buildWrappedReturn(history([100, 110], false), START + DAY - 1).pct).toBeNull()
    expect(buildWrappedReturn(history([100, 110]), START + 2 * DAY - 1).pct).toBeNull()
    expect(buildWrappedReturn(history([0, 110]), START + DAY - 1).pct).toBeNull()
  })
  it('preserves the covered index separately when Yearn marks the series partial', () => {
    const partial = history([200, 202, 204], false)
    partial.summary.growthIsPartial = { usd: true, eth: true, index: true }
    const result = buildWrappedReturn(partial, START + 2 * DAY - 1)
    expect(result.pct).toBeNull()
    expect(result.isComplete).toBe(false)
    expect(result.partial?.pct).toBeCloseTo(2)
    expect(result.partial?.points.map(({ value }) => value)).toEqual([101, 102])
    expect(buildWrappedReturn(partial, START + 3 * DAY - 1).partial).toBeUndefined()
  })
  it('requires an opening baseline for pre-year positions', () => {
    expect(buildWrappedReturn(history([null, 100, 101]), START + 2 * DAY - 1, true).pct).toBeNull()
    const missingBaseline = history([100, 101])
    missingBaseline.dataPoints.shift()
    expect(buildWrappedReturn(missingBaseline, START + DAY - 1, false).pct).toBeNull()
  })
  it('allows a first index after a new wallet enters, without inventing pre-entry returns', () => {
    const result = buildWrappedReturn(history([null, null, 100, 102]), START + 3 * DAY - 1, false)
    expect(result.pct).toBeCloseTo(2)
    expect(result.baselineDate).toBe('2026-01-02')
    expect(result.points[0]!.value).toBeNull()
  })
})

const event = (day: number, shares: bigint, chainId = 1): TimelineEvent => ({
  vaultAddress: VAULT,
  chainId,
  blockNumber: 1,
  blockTimestamp: START + day * DAY,
  sharesChange: shares
})
const meta = (chainId: number): VaultMetadata => ({
  address: VAULT,
  chainId,
  version: 'v3',
  category: 'stable',
  decimals: 18,
  token: { address: VAULT, symbol: 'USDC', decimals: 6 }
})

describe('Wrapped holding spans from the existing normalized timeline', () => {
  it('seeds pre-year balances, retains quiet holdings and keeps chain identity', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([event(-20, 10n ** 24n), event(1, 1n, 8453)]),
      new Map([
        [`1:${VAULT}`, meta(1)],
        [`8453:${VAULT}`, meta(8453)]
      ]),
      START,
      START + 10 * DAY - 1
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      chainId: 1,
      heldDays: 10,
      longestStreakDays: 10,
      longestOverlappingStreakDays: 30,
      stillHolding: true,
      hasDailyPosition: true
    })
    expect(rows[1]!.heldDays).toBe(9)
  })
  it('distinguishes a same-day exit from a short hold spanning a daily snapshot', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([
        event(0.25, 100n),
        event(0.5, -100n),
        event(0.9, 100n, 8453),
        event(1.1, -100n, 8453)
      ]),
      new Map(),
      START,
      START + 2 * DAY - 1
    )
    expect(rows.map(({ chainId, hasDailyPosition }) => [chainId, hasDailyPosition])).toEqual([
      [1, false],
      [8453, true]
    ])
  })
  it('nets simultaneous self transfers and ends the span on full exit', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([event(-1, 100n), event(2, -100n), event(2, 100n), event(5, -100n)]),
      new Map([[`1:${VAULT}`, meta(1)]]),
      START,
      START + 10 * DAY - 1
    )
    expect(rows[0]).toMatchObject({
      heldDays: 5,
      longestStreakDays: 5,
      longestOverlappingStreakDays: 6,
      stillHolding: false,
      isComplete: true
    })
  })
  it('counts an overlapping streak in full without reviving an older streak in the same vault', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([
        event(-400, 100n),
        event(-200, -100n),
        event(-80, 100n),
        event(5, 50n),
        event(8, -150n),
        event(10, 50n),
        event(40, -50n)
      ]),
      new Map([[`1:${VAULT}`, meta(1)]]),
      START,
      START + 30 * DAY - 1
    )
    expect(rows[0]).toMatchObject({
      heldDays: 28,
      longestStreakDays: 20,
      longestOverlappingStreakDays: 88,
      stillHolding: true
    })
  })
  it('treats a streak ending exactly at the start as outside the recap', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([event(-80, 100n), event(0, -100n), event(2, 100n)]),
      new Map([[`1:${VAULT}`, meta(1)]]),
      START,
      START + 10 * DAY - 1,
      new Map()
    )
    expect(rows[0]).toMatchObject({ longestStreakDays: 8, longestOverlappingStreakDays: 8 })
  })
  it('does not include positions closed before the recap year', () => {
    expect(
      summarizeWrappedPositions(
        buildPositionTimelineIndex([event(-10, 10n), event(-1, -10n)]),
        new Map(),
        START,
        START + DAY - 1
      )
    ).toEqual([])
  })
  it('marks negative balances and missing metadata incomplete', () => {
    const rows = summarizeWrappedPositions(
      buildPositionTimelineIndex([event(-1, 10n), event(1, -20n), event(2, 20n)]),
      new Map(),
      START,
      START + 3 * DAY - 1
    )
    expect(rows[0]!.isComplete).toBe(false)
  })
})

describe('Wrapped uses the main holdings context', () => {
  it('preserves the recap and marks governance unavailable when its source is rejected', async () => {
    mocks.context.mockResolvedValue({
      maxTimestamp: START + 2 * DAY - 1,
      metadataFetchFailedVaults: 0,
      rawEvents: [],
      timeline: [event(-1, 100n)],
      vaultMetadata: new Map([[`1:${VAULT}`, meta(1)]])
    })
    mocks.history.mockResolvedValue(history([120, 121, 123]))
    vi.mocked(getWrappedGovernance).mockRejectedValueOnce(Error('Governance source response exceeded 1 MiB'))

    const result = parseWrapped(await getWrapped(VAULT, undefined, true))
    expect(result.return.pct).toBeCloseTo(2.5)
    expect(result.highlights).toBeDefined()
    expect(result.highlights?.governance).toBeUndefined()
    expect(result.coverage.issues).toContain('Governance position history is unavailable.')
  })

  it('uses the pooled Growth Index and filters internal transfers from bundle activity', async () => {
    const second = '0x2222222222222222222222222222222222222222'
    const outsider = '0x3333333333333333333333333333333333333333'
    const addresses = [VAULT, second]
    const address = getBundleGrowthIdentity(addresses)
    const transfer: TRawPnlEvent = {
      kind: 'transfer',
      id: 'internal',
      chainId: 1,
      vaultAddress: VAULT,
      familyVaultAddress: VAULT,
      isStakingVault: false,
      blockNumber: 1,
      blockTimestamp: START + 1,
      logIndex: 1,
      transactionHash: '0x1',
      transactionFrom: VAULT,
      sender: VAULT,
      receiver: second,
      shares: 50n,
      scopes: { address: true, tx: false }
    }
    mocks.bundleContext.mockResolvedValue({
      address,
      maxTimestamp: START + 2 * DAY - 1,
      metadataFetchFailedVaults: 0,
      rawEvents: [transfer, { ...transfer, id: 'external', receiver: outsider, shares: 10n }],
      timeline: [event(-1, 100n), event(0.5, -10n)],
      vaultMetadata: new Map([[`1:${VAULT}`, meta(1)]])
    })
    mocks.bundlePortfolio.mockResolvedValue({ protocolReturn: { ...history([120, 121, 123]), address } })

    const result = await getWrappedBundle(addresses)
    expect(parseWrapped(result.payload)).toMatchObject({ address, addresses, activity: { transfers: 1 } })
    expect(result.payload.return.pct).toBeCloseTo(2.5)
    expect(result.payload.vaults[0]).toMatchObject({ heldDays: 2, stillHolding: true })
    expect(mocks.bundleContext).toHaveBeenCalledWith(addresses, address, mocks.settledCutoff)
    expect(mocks.bundlePortfolio).toHaveBeenCalledWith(
      address,
      'all',
      undefined,
      expect.any(Promise),
      new Set(addresses),
      mocks.settledCutoff
    )
  })

  it('breaks down the existing UTC activity totals without counting staking as direct flows', async () => {
    const hidden = '0x2222222222222222222222222222222222222222'
    const deposit = (
      family: string,
      timestamp: number,
      staking = false
    ): Extract<TRawPnlEvent, { kind: 'deposit' }> => ({
      kind: 'deposit',
      id: `${family}:${timestamp}:${staking}`,
      chainId: 1,
      vaultAddress: family,
      familyVaultAddress: family,
      isStakingVault: staking,
      blockNumber: 1,
      blockTimestamp: timestamp,
      logIndex: 1,
      transactionHash: '0x1',
      transactionFrom: VAULT,
      owner: VAULT,
      sender: VAULT,
      shares: 10n ** 24n,
      assets: 100n,
      scopes: { address: true, tx: false }
    })
    const visibleMeta = meta(1)
    const february = START + 31 * DAY
    const context = {
      maxTimestamp: february + DAY - 1,
      metadataFetchFailedVaults: 0,
      rawEvents: [
        deposit(hidden, START - 10 * DAY),
        deposit(hidden, START + 5),
        deposit(VAULT, START - DAY),
        deposit(VAULT, START + 1),
        deposit(VAULT, START + 2, true),
        { ...deposit(VAULT, february - 1), kind: 'withdrawal' },
        { ...deposit(VAULT, february, true), kind: 'withdrawal' },
        { ...deposit(VAULT, february, true), kind: 'transfer', receiver: hidden },
        deposit(VAULT, february + DAY)
      ],
      timeline: [event(-10, 100n), { ...event(-10, 100n), vaultAddress: hidden }],
      vaultMetadata: new Map([
        [`1:${VAULT}`, visibleMeta],
        [`1:${hidden}`, { ...visibleMeta, address: hidden, isHidden: true }]
      ])
    }
    mocks.context.mockResolvedValue(context)
    mocks.history.mockResolvedValue(history([100, ...Array<number>(32).fill(101)]))
    const result = parseWrapped(await getWrapped(VAULT, localHourClock('Asia/Kathmandu')!, true))
    expect(result.firstActivity).toBe(START - DAY)
    expect(result.vaults).toHaveLength(1)
    expect(result.vaults[0]!.address).toBe(VAULT)
    expect(result.activity).toMatchObject({ deposits: 1, withdrawals: 1, transfers: 1 })
    expect(result.activity.monthly).toEqual([
      {
        month: '2026-01',
        count: 3,
        byType: { deposits: 1, withdrawals: 1, transfers: 0, stakes: 1, unstakes: 0 }
      },
      {
        month: '2026-02',
        count: 2,
        byType: { deposits: 0, withdrawals: 0, transfers: 1, stakes: 0, unstakes: 1 }
      }
    ])
    expect(result.activity.hours[0]).toBe(4)
    expect(result.activity.hours[23]).toBe(1)
    expect(result.activity.localHours?.counts[5]).toBe(5)
    expect(result.activity.localHours?.byType?.[5]).toEqual({
      deposits: 1,
      withdrawals: 1,
      transfers: 1,
      stakes: 1,
      unstakes: 1
    })
    expect(result.highlights).toMatchObject({
      depositChains: [{ id: 1, name: 'ethereum' }],
      goTo: { chainId: 1, address: VAULT, deposits: 1 }
    })
    expect(mocks.vaultBalances).toHaveBeenCalledWith(
      context,
      expect.any(Map),
      Array.from({ length: 32 }, (_, index) => START + (index + 1) * DAY - 1)
    )
    expect(result.return.pct).toBeCloseTo(1)
    expect(result.coverage.chains).toEqual([{ id: 1, name: 'ethereum' }])
    expect(mocks.context).toHaveBeenCalledWith({ userAddress: VAULT, latestSettledDayTimestamp: mocks.settledCutoff })
    expect(mocks.history).toHaveBeenCalledWith(VAULT, 'all', undefined, expect.any(Promise), mocks.settledCutoff)
  })
})
