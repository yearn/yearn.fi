import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VaultMetadata } from '../types'
import { toVaultKey } from './pnlShared'
import type { TRawPnlEvent } from './pnlTypes'

const fetchHistoricalPricesForTokenTimestampsMock = vi.fn()
const getHistoricalPriceFetchFailedBatchesMock = vi.fn()
const getPriceAtTimestampMock = vi.fn()
const getSettledAddressScopedContextMock = vi.fn()
const getSettledPpsContextMock = vi.fn()
const getVaultIdentifiersMock = vi.fn()
const selectEventsMock = vi.fn()
const fetchActivityEventsByTransactionHashesMock = vi.fn()
const generateDailyTimestampsMock = vi.fn()
const generateDailyTimestampsFromRangeMock = vi.fn()
const toSettledDayTimestampMock = vi.fn()
const timestampToDateStringMock = vi.fn()
const getPPSMock = vi.fn()
const getPpsFetchFailedVaultsMock = vi.fn()
const deriveNestedVaultAssetPriceDataMock = vi.fn()
const expandNestedVaultAssetPriceRequestsMock = vi.fn()
const getNestedVaultPpsIdentifiersFromPriceRequestsMock = vi.fn()
const getCachedProtocolReturnHistoryMock = vi.fn()
const getProtocolReturnHistoryCacheKeyMock = vi.fn()
const saveCachedProtocolReturnHistoryMock = vi.fn()
const debugLogMock = vi.fn()

vi.mock('./cache', () => ({
  getCachedProtocolReturnHistorySnapshot: async (...args: unknown[]) => {
    const cached = await getCachedProtocolReturnHistoryMock(...args)
    return cached ? ('settledDate' in cached ? cached : { settledDate: args[1], response: cached }) : null
  },
  getProtocolReturnHistoryCacheKey: getProtocolReturnHistoryCacheKeyMock,
  saveCachedProtocolReturnHistory: saveCachedProtocolReturnHistoryMock
}))

vi.mock('./debug', () => ({
  debugError: vi.fn(),
  debugLog: debugLogMock,
  getHoldingsProgressReporter: vi.fn(() => undefined),
  reportHoldingsProgress: vi.fn(),
  withHoldingsProgressReporter: (_reporter: unknown, fn: () => Promise<unknown>) => fn()
}))

vi.mock('./prices', () => ({
  fetchHistoricalPricesForTokenTimestamps: fetchHistoricalPricesForTokenTimestampsMock,
  getChainPrefix: vi.fn(() => 'ethereum'),
  getHistoricalPriceFetchFailedBatches: getHistoricalPriceFetchFailedBatchesMock,
  getPriceAtTimestamp: getPriceAtTimestampMock
}))

vi.mock('./settledHoldingsContext', () => ({
  getSettledAddressScopedContext: getSettledAddressScopedContextMock,
  getSettledPpsContext: getSettledPpsContextMock,
  getVaultIdentifiers: getVaultIdentifiersMock,
  selectEvents: selectEventsMock
}))

vi.mock('./graphql', () => ({
  fetchActivityEventsByTransactionHashes: fetchActivityEventsByTransactionHashesMock
}))

vi.mock('./holdings', () => ({
  generateDailyTimestamps: generateDailyTimestampsMock,
  generateDailyTimestampsFromRange: generateDailyTimestampsFromRangeMock,
  toSettledDayTimestamp: toSettledDayTimestampMock,
  timestampToDateString: timestampToDateStringMock
}))

vi.mock('./kong', () => ({
  getPPS: getPPSMock,
  getPpsFetchFailedVaults: getPpsFetchFailedVaultsMock
}))

vi.mock('./nestedVaultPrices', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nestedVaultPrices')>()),
  expandNestedVaultAssetPriceRequests: expandNestedVaultAssetPriceRequestsMock,
  deriveNestedVaultAssetPriceData: deriveNestedVaultAssetPriceDataMock,
  getNestedVaultPpsIdentifiersFromPriceRequests: getNestedVaultPpsIdentifiersFromPriceRequestsMock,
  mergeVaultIdentifiers: vi.fn((identifiers: unknown[]) => identifiers)
}))

vi.mock('./pnlEvents', () => ({
  mergeAddressScopedRawPnlEventsWithTransactionActivity: vi.fn((events: TRawPnlEvent[]) => events)
}))

const USER = '0x1111111111111111111111111111111111111111'
const OTHER = '0x2222222222222222222222222222222222222222'
const VAULT = '0x3333333333333333333333333333333333333333'
const NESTED_VAULT = '0x5555555555555555555555555555555555555555'
const ASSET = '0x4444444444444444444444444444444444444444'
const ONE = 10n ** 18n
const HISTORY_START_TIMESTAMP = 1_704_067_200
const VAULT_KEY = toVaultKey(1, VAULT)
const NESTED_VAULT_KEY = toVaultKey(1, NESTED_VAULT)
const ASSET_PRICE_KEY = `ethereum:${ASSET}`
const NESTED_VAULT_PRICE_KEY = `ethereum:${NESTED_VAULT}`
const WETH_PRICE_KEY = 'ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'

const metadata = new Map<string, VaultMetadata>([
  [
    VAULT_KEY,
    {
      address: VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: ASSET,
        symbol: 'TST',
        decimals: 18
      },
      decimals: 18
    }
  ]
])
const nestedMetadata = new Map<string, VaultMetadata>([
  [
    VAULT_KEY,
    {
      ...metadata.get(VAULT_KEY)!,
      token: {
        address: NESTED_VAULT,
        symbol: 'yvTST',
        decimals: 18
      }
    }
  ],
  [
    NESTED_VAULT_KEY,
    {
      address: NESTED_VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: ASSET,
        symbol: 'TST',
        decimals: 18
      },
      decimals: 18
    }
  ]
])

const event = {
  kind: 'deposit',
  id: 'deposit',
  chainId: 1,
  vaultAddress: VAULT,
  familyVaultAddress: VAULT,
  isStakingVault: false,
  blockNumber: 1,
  blockTimestamp: 1_600_000_000,
  logIndex: 0,
  transactionHash: '0xdeposit',
  transactionFrom: USER,
  owner: USER,
  sender: USER,
  shares: 100n * ONE,
  assets: 100n * ONE,
  scopes: {
    address: true,
    tx: false
  }
} as TRawPnlEvent
const EVENT_RECEIPT_DAY_TIMESTAMP = Math.floor(event.blockTimestamp / 86_400) * 86_400
const DEFAULT_LATEST_SETTLED_TIMESTAMP = EVENT_RECEIPT_DAY_TIMESTAMP + 4 * 86_400 - 1

const settledContext = {
  address: USER,
  latestSettledDayTimestamp: DEFAULT_LATEST_SETTLED_TIMESTAMP - 1,
  maxTimestamp: DEFAULT_LATEST_SETTLED_TIMESTAMP,
  events: {
    deposits: [],
    withdrawals: [],
    transfersIn: [],
    transfersOut: []
  },
  timeline: [],
  hasActivity: true,
  rawEvents: [event],
  rawVaultIdentifiers: [{ chainId: 1, vaultAddress: VAULT }],
  vaultMetadata: metadata,
  metadataFetchFailedVaults: 0,
  selectedEvents: [event],
  selectedVaultIdentifiers: [{ chainId: 1, vaultAddress: VAULT }],
  ppsIdentifiers: [{ chainId: 1, vaultAddress: VAULT }],
  ppsData: new Map([[VAULT_KEY, new Map([[HISTORY_START_TIMESTAMP + 1, 1]])]])
}

function emptyGrowthResponse(generatedAt: string) {
  return {
    generatedAt,
    summary: {
      totalVaults: 0,
      completeVaults: 0,
      partialVaults: 0,
      isComplete: true
    },
    vaults: []
  }
}

async function runNestedHybridHistoryScenario(hasExitPrice: boolean) {
  const day = 86_400
  const depositTimestamp = EVENT_RECEIPT_DAY_TIMESTAMP
  const exitTimestamp = depositTimestamp + 2 * day
  const firstHistoryTimestamp = depositTimestamp + day + 1
  const finalHistoryTimestamp = exitTimestamp + day + 1
  const events = [
    { ...event, blockTimestamp: depositTimestamp },
    {
      ...event,
      kind: 'withdrawal',
      id: 'nested-partial-withdrawal',
      blockNumber: 2,
      blockTimestamp: exitTimestamp,
      transactionHash: '0xnested-partial-withdrawal',
      shares: 50n * ONE,
      assets: 60n * ONE
    }
  ] as TRawPnlEvent[]
  const outerPpsData = new Map([
    [firstHistoryTimestamp, 1],
    [finalHistoryTimestamp, 1.2]
  ])
  const innerPpsData = new Map([
    [depositTimestamp, 1],
    [depositTimestamp + day, 1],
    [exitTimestamp, 3]
  ])
  const ppsData = new Map([
    [VAULT_KEY, outerPpsData],
    [NESTED_VAULT_KEY, innerPpsData]
  ])
  const nestedContext = {
    ...settledContext,
    rawEvents: events,
    selectedEvents: events,
    vaultMetadata: nestedMetadata,
    ppsIdentifiers: [
      { chainId: 1, vaultAddress: VAULT },
      { chainId: 1, vaultAddress: NESTED_VAULT }
    ],
    ppsData
  }
  const underlyingPrices = new Map<number, number>([
    [depositTimestamp, 1],
    [depositTimestamp + day, 2],
    [finalHistoryTimestamp, 2],
    ...(hasExitPrice ? ([[exitTimestamp, 9]] as const) : [])
  ])
  const nestedVaultPrices = new Map<number, number>(hasExitPrice ? [[exitTimestamp, 27]] : [])
  const wethPrices = new Map([
    [depositTimestamp, 1],
    [depositTimestamp + day, 1]
  ])
  const actualNestedVaultPrices = await vi.importActual<typeof import('./nestedVaultPrices')>('./nestedVaultPrices')
  expandNestedVaultAssetPriceRequestsMock.mockImplementation(
    actualNestedVaultPrices.expandNestedVaultAssetPriceRequests
  )
  deriveNestedVaultAssetPriceDataMock.mockImplementation(actualNestedVaultPrices.deriveNestedVaultAssetPriceData)
  generateDailyTimestampsMock.mockReturnValue([firstHistoryTimestamp - 1, finalHistoryTimestamp - 1])
  getSettledAddressScopedContextMock.mockResolvedValue(nestedContext)
  getSettledPpsContextMock.mockResolvedValue(nestedContext)
  selectEventsMock.mockReturnValue({
    events,
    vaultIdentifiers: nestedContext.selectedVaultIdentifiers
  })
  getNestedVaultPpsIdentifiersFromPriceRequestsMock.mockReturnValue([{ chainId: 1, vaultAddress: NESTED_VAULT }])
  getPPSMock.mockImplementation((ppsMap: Map<number, number>, timestamp: number) => {
    if (ppsMap === innerPpsData) {
      return timestamp >= exitTimestamp ? 3 : 1
    }
    return timestamp >= exitTimestamp ? 1.2 : 1
  })
  getPriceAtTimestampMock.mockImplementation((priceMap: Map<number, number>, timestamp: number) => {
    const latestPrice = Array.from(priceMap.entries())
      .filter(([priceTimestamp, price]) => priceTimestamp <= timestamp && price > 0)
      .toSorted(([leftTimestamp], [rightTimestamp]) => leftTimestamp - rightTimestamp)
      .at(-1)
    return latestPrice?.[1] ?? 0
  })
  fetchHistoricalPricesForTokenTimestampsMock.mockImplementation(async (requests: Array<{ address: string }>) =>
    requests[0]?.address.toLowerCase() === WETH_PRICE_KEY.split(':')[1]
      ? new Map([[WETH_PRICE_KEY, wethPrices]])
      : new Map([
          [NESTED_VAULT_PRICE_KEY, nestedVaultPrices],
          [ASSET_PRICE_KEY, underlyingPrices]
        ])
  )

  const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
  const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')
  const receiptDerivationArgs = deriveNestedVaultAssetPriceDataMock.mock.calls[0]?.[0] as
    | Parameters<typeof actualNestedVaultPrices.deriveNestedVaultAssetPriceData>[0]
    | undefined
  const exitDerivationArgs = deriveNestedVaultAssetPriceDataMock.mock.calls[1]?.[0] as
    | Parameters<typeof actualNestedVaultPrices.deriveNestedVaultAssetPriceData>[0]
    | undefined

  return {
    depositTimestamp,
    exitTimestamp,
    firstHistoryTimestamp,
    finalHistoryTimestamp,
    response,
    receiptDerivationArgs,
    exitDerivationArgs
  }
}

describe('getHoldingsProtocolReturnHistory', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    generateDailyTimestampsMock.mockReturnValue([DEFAULT_LATEST_SETTLED_TIMESTAMP - 1])
    generateDailyTimestampsFromRangeMock.mockReturnValue([HISTORY_START_TIMESTAMP, HISTORY_START_TIMESTAMP + 86_400])
    toSettledDayTimestampMock.mockImplementation((timestamp: number) => timestamp + 1)
    timestampToDateStringMock.mockImplementation((timestamp: number) => `date-${timestamp}`)
    getPPSMock.mockReturnValue(1)
    getPpsFetchFailedVaultsMock.mockReturnValue(0)
    expandNestedVaultAssetPriceRequestsMock.mockImplementation((requests: unknown[]) => requests)
    deriveNestedVaultAssetPriceDataMock.mockImplementation(
      ({ priceData }: { priceData: Map<string, Map<number, number>> }) => priceData
    )
    getNestedVaultPpsIdentifiersFromPriceRequestsMock.mockReturnValue([])
    getHistoricalPriceFetchFailedBatchesMock.mockReturnValue(0)
    getPriceAtTimestampMock.mockReturnValue(1)
    getCachedProtocolReturnHistoryMock.mockResolvedValue(null)
    getProtocolReturnHistoryCacheKeyMock.mockReturnValue('protocol-return-history-cache-key')
    saveCachedProtocolReturnHistoryMock.mockResolvedValue(true)
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
            [EVENT_RECEIPT_DAY_TIMESTAMP + 86_400, 1],
            [DEFAULT_LATEST_SETTLED_TIMESTAMP, 1]
          ])
        ],
        [
          WETH_PRICE_KEY,
          new Map([
            [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
            [EVENT_RECEIPT_DAY_TIMESTAMP + 86_400, 1]
          ])
        ]
      ])
    )
    fetchActivityEventsByTransactionHashesMock.mockResolvedValue({
      deposits: [],
      withdrawals: [],
      transfers: []
    })
    getVaultIdentifiersMock.mockReturnValue([{ chainId: 1, vaultAddress: VAULT }])
    getSettledAddressScopedContextMock.mockResolvedValue(settledContext)
    getSettledPpsContextMock.mockResolvedValue(settledContext)
    selectEventsMock.mockReturnValue({
      events: settledContext.selectedEvents,
      vaultIdentifiers: settledContext.selectedVaultIdentifiers
    })
  })

  it('starts all timeframe at the supported history floor', async () => {
    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')

    const response = await getHoldingsProtocolReturnHistory(USER, 'all')

    expect(generateDailyTimestampsFromRangeMock).toHaveBeenCalledWith(
      HISTORY_START_TIMESTAMP,
      DEFAULT_LATEST_SETTLED_TIMESTAMP - 1
    )
    expect(response.dataPoints.map((point) => point.timestamp)).toEqual([
      HISTORY_START_TIMESTAMP + 1,
      HISTORY_START_TIMESTAMP + 86_401
    ])
    expect(response).not.toHaveProperty('growth')
    expect(saveCachedProtocolReturnHistoryMock).toHaveBeenCalledWith(
      {
        userAddress: USER,
        timeframe: 'all',
        vaultScope: undefined
      },
      `date-${DEFAULT_LATEST_SETTLED_TIMESTAMP}`,
      [{ address: VAULT, chainId: 1 }],
      expect.objectContaining({ protocolReturn: response }),
      expect.any(Number)
    )
  })

  it('derives portfolio growth from the final protocol-return vaults', async () => {
    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')

    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

    expect(response.growth.generatedAt).toBe(response.protocolReturn.generatedAt)
    expect(response.growth.summary).toEqual({
      totalVaults: 1,
      completeVaults: 1,
      partialVaults: 0,
      isComplete: true
    })
    expect(response.growth.vaults).toEqual([
      {
        chainId: 1,
        vaultAddress: VAULT,
        status: 'ok',
        issues: [],
        baselineUsd: 100,
        baselineExposureUsdYears: expect.any(Number),
        growthUnderlying: 0,
        growthUsd: 0,
        growthPct: 0,
        annualizedProtocolReturnPct: 0,
        metadata: {
          symbol: 'TST',
          decimals: 18,
          assetDecimals: 18,
          tokenAddress: ASSET
        }
      }
    ])
  })

  it('keeps two-token USD and Index history complete when current prices enable shared range batching', async () => {
    vi.stubEnv('YEARN_PRICES_API_KEY', 'test-key')
    vi.stubEnv('YEARN_PRICES_BASE_URL', 'https://prices.example')
    const prices = await vi.importActual<typeof import('@/server/lib/holdings/services/prices')>(
      '@/server/lib/holdings/services/prices'
    )
    fetchHistoricalPricesForTokenTimestampsMock.mockImplementation(prices.fetchHistoricalPricesForTokenTimestamps)
    getPriceAtTimestampMock.mockImplementation(prices.getPriceAtTimestamp)
    const day = 86_400
    const firstDay = 1_767_312_000 // Jan 2, 2026
    const latest = firstDay + 3 * day - 1
    const secondAsset = '0x6666666666666666666666666666666666666666'
    const vaultMetadata = new Map([
      ...metadata,
      [
        NESTED_VAULT_KEY,
        {
          ...metadata.get(VAULT_KEY)!,
          address: NESTED_VAULT,
          token: { address: secondAsset, symbol: 'SECOND', decimals: 18 }
        }
      ] as const
    ])
    const events = [
      { ...event, blockTimestamp: firstDay },
      {
        ...event,
        id: 'second-token-deposit',
        vaultAddress: NESTED_VAULT,
        familyVaultAddress: NESTED_VAULT,
        blockTimestamp: firstDay
      },
      {
        ...event,
        id: 'second-token-top-up',
        vaultAddress: NESTED_VAULT,
        familyVaultAddress: NESTED_VAULT,
        blockNumber: 2,
        blockTimestamp: firstDay + day
      }
    ]
    const vaultIdentifiers = [
      { chainId: 1, vaultAddress: VAULT },
      { chainId: 1, vaultAddress: NESTED_VAULT }
    ]
    const context = {
      ...settledContext,
      latestSettledDayTimestamp: latest - 1,
      maxTimestamp: latest,
      vaultMetadata,
      rawEvents: events,
      selectedEvents: events,
      rawVaultIdentifiers: vaultIdentifiers,
      selectedVaultIdentifiers: vaultIdentifiers,
      ppsIdentifiers: vaultIdentifiers,
      ppsData: new Map([
        [VAULT_KEY, new Map([[firstDay, 1]])],
        [NESTED_VAULT_KEY, new Map([[firstDay, 1]])]
      ])
    }
    getSettledAddressScopedContextMock.mockResolvedValue(context)
    getSettledPpsContextMock.mockResolvedValue(context)
    getVaultIdentifiersMock.mockReturnValue(vaultIdentifiers)
    selectEventsMock.mockReturnValue({ events, vaultIdentifiers })
    getPPSMock.mockImplementation((_timeline: unknown, timestamp: number) =>
      timestamp >= firstDay + 2 * day ? 1.1 : 1
    )
    generateDailyTimestampsMock.mockReturnValue([firstDay + day - 2, firstDay + 2 * day - 2, latest - 1])
    const fetchStub = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input))
      const coins = JSON.parse(url.searchParams.get('coins')!) as Record<string, number[]>
      return new Response(
        JSON.stringify({
          coins: Object.fromEntries(
            Object.keys(coins).map((key) => [
              key,
              {
                symbol: 'TKN',
                prices: [0, 1, 2].map((offset) => ({
                  timestamp: firstDay + (offset + 1) * day - 1,
                  price: 1,
                  confidence: 1
                }))
              }
            ])
          )
        })
      )
    })
    vi.stubGlobal('fetch', fetchStub)

    const { getHoldingsProtocolReturnPortfolio } = await import('@/server/lib/holdings/services/pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

    expect(response.growth.summary).toMatchObject({
      totalVaults: 2,
      completeVaults: 2,
      partialVaults: 0,
      isComplete: true
    })
    expect(response.growth.vaults.map((vault) => vault.issues)).toEqual([[], []])
    expect(response.growth.vaults.reduce((sum, vault) => sum + vault.growthUsd!, 0)).toBeCloseTo(30)
    expect(response.protocolReturn.dataPoints.at(-1)).toMatchObject({
      growthWeightUsd: expect.closeTo(30),
      growthIndex: expect.closeTo(110)
    })
    expect(response.protocolReturn.familySeries).toHaveLength(2)
    expect(
      fetchStub.mock.calls.some(([input]) => new URL(String(input)).pathname === '/api/prices/rangeHistorical')
    ).toBe(true)
  })

  it.each(['withdrawal', 'transfer_out'] as const)(
    'excludes a current-day %s from settled rows, charts, and price requests',
    async (exitKind) => {
      const currentDayTimestamp = DEFAULT_LATEST_SETTLED_TIMESTAMP + 1
      const currentDayExit = {
        ...event,
        ...(exitKind === 'withdrawal'
          ? { kind: 'withdrawal', owner: USER }
          : { kind: 'transfer', sender: USER, receiver: OTHER }),
        id: `current-day-${exitKind}`,
        blockNumber: 2,
        blockTimestamp: currentDayTimestamp,
        transactionHash: `0xcurrent-day-${exitKind}`,
        shares: 50n * ONE,
        assets: 1_000n * ONE
      } as TRawPnlEvent
      const events = [event, currentDayExit]
      generateDailyTimestampsMock.mockReturnValue([
        DEFAULT_LATEST_SETTLED_TIMESTAMP - 86_401,
        DEFAULT_LATEST_SETTLED_TIMESTAMP - 1
      ])
      selectEventsMock.mockReturnValue({
        events,
        vaultIdentifiers: settledContext.selectedVaultIdentifiers
      })
      getPPSMock.mockImplementation((_ppsMap: Map<number, number>, timestamp: number) =>
        timestamp >= DEFAULT_LATEST_SETTLED_TIMESTAMP ? 1.1 : 1
      )

      const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
      const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')
      const rowGrowthUsd = response.growth.vaults[0]?.growthUsd
      const requestedSeries = fetchHistoricalPricesForTokenTimestampsMock.mock.calls.flatMap(
        ([requests]) => requests as Array<{ address: string; timestamps: number[] }>
      )
      const assetRequest = requestedSeries.find((request) => request.address.toLowerCase() === ASSET.toLowerCase())

      expect(fetchActivityEventsByTransactionHashesMock.mock.calls[0]?.[0]).toEqual(new Map([[1, ['0xdeposit']]]))
      expect(fetchActivityEventsByTransactionHashesMock.mock.calls[0]?.[1]).toBe(DEFAULT_LATEST_SETTLED_TIMESTAMP)
      expect(getSettledPpsContextMock.mock.calls[0]?.[0]).not.toHaveProperty('vaultIdentifiers')
      expect(assetRequest?.timestamps).toEqual([
        EVENT_RECEIPT_DAY_TIMESTAMP,
        EVENT_RECEIPT_DAY_TIMESTAMP + 86_400,
        DEFAULT_LATEST_SETTLED_TIMESTAMP
      ])
      expect(response.growth.vaults[0]?.issues).toEqual([])
      expect(response.growth.vaults[0]?.growthUnderlying).toBeCloseTo(10)
      expect(rowGrowthUsd).toBeCloseTo(10)
    }
  )

  it('requests exit-day USD prices without expanding receipt ETH timestamps', async () => {
    const day = 86_400
    const depositTimestamp = Math.floor(event.blockTimestamp / day) * day
    const exitTimestamp = depositTimestamp + 3 * day
    const events = [
      { ...event, blockTimestamp: depositTimestamp },
      {
        ...event,
        kind: 'withdrawal',
        id: 'withdrawal',
        blockNumber: 2,
        blockTimestamp: exitTimestamp,
        transactionHash: '0xwithdrawal',
        shares: 50n * ONE,
        assets: 60n * ONE
      }
    ] as TRawPnlEvent[]
    generateDailyTimestampsMock.mockReturnValue([exitTimestamp + day])
    selectEventsMock.mockReturnValue({
      events,
      vaultIdentifiers: settledContext.selectedVaultIdentifiers
    })

    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    await getHoldingsProtocolReturnPortfolio(USER, '1y')

    const requestedSeries = fetchHistoricalPricesForTokenTimestampsMock.mock.calls.flatMap(
      ([requests]) => requests as Array<{ address: string; timestamps: number[] }>
    )
    const assetRequest = requestedSeries.find((request) => request.address.toLowerCase() === ASSET.toLowerCase())
    const wethRequest = requestedSeries.find(
      (request) => request.address.toLowerCase() === WETH_PRICE_KEY.split(':')[1]
    )

    expect(assetRequest?.timestamps).toEqual([
      depositTimestamp,
      depositTimestamp + day,
      exitTimestamp,
      exitTimestamp + day + 1
    ])
    expect(wethRequest?.timestamps).toEqual([depositTimestamp, depositTimestamp + day])
  })

  it('uses the settled quote for open growth while preserving receipt weights and realized exit prices', async () => {
    const day = 86_400
    const depositTimestamp = Math.floor(event.blockTimestamp / day) * day
    const exitTimestamp = depositTimestamp + 2 * day
    const firstHistoryTimestamp = depositTimestamp + day + 1
    const finalHistoryTimestamp = exitTimestamp + day + 1
    timestampToDateStringMock.mockImplementation((timestamp: number) =>
      new Date(timestamp * 1_000).toISOString().slice(0, 10)
    )
    const events = [
      { ...event, blockTimestamp: depositTimestamp },
      {
        ...event,
        kind: 'withdrawal',
        id: 'partial-withdrawal',
        blockNumber: 2,
        blockTimestamp: exitTimestamp,
        transactionHash: '0xpartial-withdrawal',
        shares: 50n * ONE,
        assets: 60n * ONE
      }
    ] as TRawPnlEvent[]
    const assetPrices = new Map([
      [depositTimestamp, 1],
      [depositTimestamp + day, 2],
      [exitTimestamp, 3],
      [finalHistoryTimestamp, 5]
    ])
    const wethPrices = new Map([
      [depositTimestamp, 1],
      [depositTimestamp + day, 1]
    ])
    generateDailyTimestampsMock.mockReturnValue([firstHistoryTimestamp - 1, finalHistoryTimestamp - 1])
    selectEventsMock.mockReturnValue({
      events,
      vaultIdentifiers: settledContext.selectedVaultIdentifiers
    })
    getPPSMock.mockImplementation((_ppsMap: Map<number, number>, timestamp: number) =>
      timestamp >= exitTimestamp ? 1.2 : 1
    )
    getPriceAtTimestampMock.mockImplementation(
      (priceMap: Map<number, number>, timestamp: number) => priceMap.get(timestamp) ?? 0
    )
    fetchHistoricalPricesForTokenTimestampsMock.mockImplementation(async (requests: Array<{ address: string }>) =>
      requests[0]?.address.toLowerCase() === WETH_PRICE_KEY.split(':')[1]
        ? new Map([[WETH_PRICE_KEY, wethPrices]])
        : new Map([[ASSET_PRICE_KEY, assetPrices]])
    )

    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')
    const rowGrowthUsd = response.growth.vaults[0]?.growthUsd

    expect(response.protocolReturn.dataPoints.map((point) => point.timestamp)).toEqual([
      firstHistoryTimestamp,
      finalHistoryTimestamp
    ])
    expect(response.growth.vaults[0]?.baselineUsd).toBeCloseTo(500)
    expect(rowGrowthUsd).toBeCloseTo(80)
    expect(response.protocolReturn.dataPoints.at(-1)?.growthWeightUsd).toBeCloseTo(20)
    expect(response.protocolReturn.dataPoints.at(-1)?.growthWeightEth).toBeCloseTo(20)
    expect(response.protocolReturn.dataPoints.at(-1)?.growthIndex).toBeCloseTo(120)
    expect(response.protocolReturn).not.toHaveProperty('chartTransactions')
    expect(response.lifetimeCashFlowsUsd).toEqual([
      {
        date: new Date(depositTimestamp * 1_000).toISOString().slice(0, 10),
        inflow: 100,
        outflow: 0,
        isComplete: true
      },
      { date: new Date(exitTimestamp * 1_000).toISOString().slice(0, 10), inflow: 0, outflow: 180, isComplete: true }
    ])
    const receiptPrices = deriveNestedVaultAssetPriceDataMock.mock.calls[0]?.[0].priceData.get(ASSET_PRICE_KEY)
    expect(receiptPrices.has(finalHistoryTimestamp)).toBe(false)
    const exitPrices = deriveNestedVaultAssetPriceDataMock.mock.calls[1]?.[0].priceData.get(ASSET_PRICE_KEY)
    expect(exitPrices.has(finalHistoryTimestamp)).toBe(false)
  })

  it.each([false, true])('offsets vault moves within the included vaults (missing price: %s)', async (missingPrice) => {
    const firstDay = EVENT_RECEIPT_DAY_TIMESTAMP
    const secondDay = firstDay + 86_400
    const thirdDay = secondDay + 86_400
    const formatDate = (timestamp: number): string => new Date(timestamp * 1_000).toISOString().slice(0, 10)
    timestampToDateStringMock.mockImplementation(formatDate)
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay, thirdDay])

    const secondVault = { vaultAddress: NESTED_VAULT, familyVaultAddress: NESTED_VAULT }
    const withdrawal = { ...event, kind: 'withdrawal' as const, blockTimestamp: secondDay, blockNumber: 2 }
    const events: TRawPnlEvent[] = [
      { ...event, blockTimestamp: firstDay } as TRawPnlEvent,
      { ...withdrawal, id: 'move-out', transactionHash: '0xmove', shares: 30n * ONE, assets: 30n * ONE },
      {
        ...withdrawal,
        ...secondVault,
        id: 'move-in',
        kind: 'deposit',
        transactionHash: '0xmove',
        shares: 30n * ONE,
        assets: 30n * ONE
      },
      {
        ...withdrawal,
        ...secondVault,
        id: 'external-deposit',
        kind: 'deposit',
        transactionHash: '0xdeposit2',
        shares: 20n * ONE,
        assets: 20n * ONE
      },
      { ...withdrawal, id: 'external-withdraw', transactionHash: '0xout', shares: 5n * ONE, assets: 5n * ONE },
      ...(missingPrice
        ? [{ ...withdrawal, id: 'unpriced-withdraw', transactionHash: '0xunpriced', blockTimestamp: thirdDay }]
        : [])
    ]
    const vaultIdentifiers = [...settledContext.selectedVaultIdentifiers, { chainId: 1, vaultAddress: NESTED_VAULT }]
    const context = {
      ...settledContext,
      vaultMetadata: new Map([...metadata, [NESTED_VAULT_KEY, { ...metadata.get(VAULT_KEY)!, address: NESTED_VAULT }]]),
      ppsData: new Map([...settledContext.ppsData, [NESTED_VAULT_KEY, new Map([[firstDay, 1]])]])
    }
    getVaultIdentifiersMock.mockReturnValue(vaultIdentifiers)
    getSettledAddressScopedContextMock.mockResolvedValue(context)
    getSettledPpsContextMock.mockResolvedValue(context)
    selectEventsMock.mockReturnValue({ events, vaultIdentifiers })
    const prices = new Map([
      [firstDay, 1],
      [secondDay, 1]
    ])
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [ASSET_PRICE_KEY, prices],
        [WETH_PRICE_KEY, prices]
      ])
    )

    const { getHoldingsProtocolReturnPortfolio } = await import('@/server/lib/holdings/services/pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

    expect(response.lifetimeCashFlowsUsd).toEqual(
      missingPrice
        ? [{ date: formatDate(secondDay), inflow: 50, outflow: 0, isComplete: true }]
        : [
            { date: formatDate(firstDay), inflow: 100, outflow: 0, isComplete: true },
            { date: formatDate(secondDay), inflow: 20, outflow: 5, isComplete: true }
          ]
    )
    expect(response.cashFlowCoverage).toEqual(
      missingPrice ? { excludedVaultCount: 1, hasIncludedVaults: true } : undefined
    )
  })

  it.each([undefined, 0, Number.NaN])(
    'does not replace an unavailable settled quote (%s) with a receipt price',
    async (price) => {
      generateDailyTimestampsMock.mockReturnValue([
        EVENT_RECEIPT_DAY_TIMESTAMP + 86_400,
        DEFAULT_LATEST_SETTLED_TIMESTAMP - 1
      ])
      getPPSMock.mockImplementation((_ppsMap: Map<number, number>, timestamp: number) =>
        timestamp >= DEFAULT_LATEST_SETTLED_TIMESTAMP ? 1.1 : 1
      )
      fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
        new Map([
          [
            ASSET_PRICE_KEY,
            new Map([
              [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
              ...(price === undefined ? [] : [[DEFAULT_LATEST_SETTLED_TIMESTAMP, price] as const])
            ])
          ],
          [WETH_PRICE_KEY, new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])]
        ])
      )
      const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
      const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

      expect(response.growth.vaults[0]).toMatchObject({ status: 'partial', growthUsd: null })
      expect(response.growth.vaults[0]?.growthUnderlying).toBeCloseTo(10)
      expect(response.growth.summary.isComplete).toBe(false)
      expect(response.protocolReturn.dataPoints.at(-1)?.growthWeightUsd).toBeCloseTo(10)
      expect(response.protocolReturn.dataPoints.at(-1)?.growthWeightEth).toBeCloseTo(10)
      expect(response.protocolReturn.summary.growthIsPartial).toEqual({ usd: false, eth: false, index: false })
      expect(response.protocolReturn.familySeries).toHaveLength(1)
      expect(response.protocolReturn.familySeries[0]?.dataPoints.at(-1)?.growthWeightUsd).toBeCloseTo(10)
    }
  )

  it('keeps fully realized exit-time USD growth when the settled quote is unavailable', async () => {
    const exitTimestamp = EVENT_RECEIPT_DAY_TIMESTAMP + 2 * 86_400
    selectEventsMock.mockReturnValue({
      events: [
        event,
        {
          ...event,
          kind: 'withdrawal',
          id: 'full-exit',
          blockNumber: 2,
          blockTimestamp: exitTimestamp,
          transactionHash: '0xfull-exit',
          shares: 100n * ONE,
          assets: 120n * ONE
        }
      ],
      vaultIdentifiers: settledContext.selectedVaultIdentifiers
    })
    getPPSMock.mockReturnValue(1.2)
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
            [exitTimestamp, 3]
          ])
        ],
        [WETH_PRICE_KEY, new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])]
      ])
    )
    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

    expect(response.growth.vaults[0]).toMatchObject({ status: 'ok', growthUnderlying: 20, growthUsd: 60 })
  })

  it('keeps an exit-only nested price out of the receipt reference series', async () => {
    const scenario = await runNestedHybridHistoryScenario(true)
    const rowGrowthUsd = scenario.response.growth.vaults[0]?.growthUsd

    expect(scenario.receiptDerivationArgs?.priceData.get(NESTED_VAULT_PRICE_KEY)?.has(scenario.exitTimestamp)).toBe(
      false
    )
    expect(scenario.receiptDerivationArgs?.priceData.get(ASSET_PRICE_KEY)?.has(scenario.exitTimestamp)).toBe(false)
    expect(scenario.exitDerivationArgs?.priceData.get(NESTED_VAULT_PRICE_KEY)?.get(scenario.exitTimestamp)).toBe(27)
    expect(scenario.exitDerivationArgs?.underlyingPriceLookup).toBe('exact')
    expect(scenario.response.growth.vaults[0]).toMatchObject({
      status: 'ok',
      issues: [],
      baselineUsd: 200
    })
    expect(rowGrowthUsd).toBeCloseTo(1430)
  })

  it('does not synthesize a missing nested exit price from an older receipt underlying price', async () => {
    const scenario = await runNestedHybridHistoryScenario(false)
    const rowGrowthUsd = scenario.response.growth.vaults[0]?.growthUsd

    expect(scenario.exitDerivationArgs?.priceData.get(NESTED_VAULT_PRICE_KEY)?.has(scenario.exitTimestamp)).toBe(false)
    expect(scenario.exitDerivationArgs?.priceData.get(ASSET_PRICE_KEY)?.has(scenario.depositTimestamp)).toBe(false)
    expect(scenario.exitDerivationArgs?.priceData.get(ASSET_PRICE_KEY)?.has(scenario.exitTimestamp)).toBe(false)
    expect(scenario.exitDerivationArgs?.underlyingPriceLookup).toBe('exact')
    expect(scenario.response.growth.vaults[0]).toMatchObject({
      status: 'ok',
      issues: ['missing_exit_price'],
      baselineUsd: 200
    })
    expect(rowGrowthUsd).toBeCloseTo(520)
  })

  it('keeps latest-price row growth but excludes a vault with missing receipt prices from weighted charts', async () => {
    const firstTimestamp = event.blockTimestamp + 1
    const secondTimestamp = firstTimestamp + 100
    generateDailyTimestampsMock.mockReturnValue([event.blockTimestamp, event.blockTimestamp + 100])
    getPriceAtTimestampMock.mockReturnValue(0)
    getPPSMock.mockImplementation((_ppsMap: Map<number, number>, timestamp: number) =>
      timestamp >= secondTimestamp ? 1.1 : 1
    )
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [ASSET_PRICE_KEY, new Map([[secondTimestamp, 3]])],
        [WETH_PRICE_KEY, new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])]
      ])
    )

    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')
    const growthVault = response.growth.vaults[0]

    expect(response.protocolReturn.summary.isComplete).toBe(false)
    expect(response.protocolReturn.summary.incompleteVaults).toEqual([
      expect.objectContaining({
        chainId: 1,
        vaultAddress: VAULT,
        status: 'missing_receipt_price',
        issues: ['missing_receipt_price']
      })
    ])
    expect(growthVault).toMatchObject({
      status: 'ok',
      issues: [],
      baselineUsd: 300,
      baselineExposureUsdYears: expect.any(Number),
      annualizedProtocolReturnPct: expect.any(Number)
    })
    expect(growthVault?.growthUsd).toBeCloseTo(30)
    expect(growthVault?.growthPct).toBeCloseTo(10)
    expect(response.protocolReturn.dataPoints.map((point) => point.growthWeightUsd)).toEqual([null, null])
    expect(response.protocolReturn.summary.growthIsPartial).toEqual({ usd: true, eth: true, index: true })
    expect(response.protocolReturn.familySeries).toEqual([])
  })

  it('reports ETH-only incomplete coverage without excluding USD or Index', async () => {
    const assetPrices = new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])
    const ethPrices = new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 2]])
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [ASSET_PRICE_KEY, assetPrices],
        [WETH_PRICE_KEY, ethPrices]
      ])
    )
    getPriceAtTimestampMock.mockImplementation((prices: Map<number, number>) => (prices === ethPrices ? 0 : 1))
    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y')
    expect(response.summary.growthIsPartial).toEqual({ usd: false, eth: true, index: false })
    expect(response.dataPoints[0]).toMatchObject({ growthWeightUsd: 0, growthWeightEth: null, growthIndex: 100 })
  })

  it('normalizes string decimals in cached portfolio growth metadata', async () => {
    const generatedAt = '2026-07-15T00:00:00.000Z'
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      protocolReturn: {
        address: USER,
        version: 'all',
        timeframe: '1y',
        generatedAt,
        summary: {
          totalVaults: 1,
          completeVaults: 1,
          partialVaults: 0,
          recommendedGrowthDisplay: 'index',
          recommendedGrowthDisplayReason: 'mixed',
          openBaselineCompositionUsd: { stable: 1, ethFamily: 0, other: 0 },
          isComplete: true
        },
        dataPoints: [],
        familySeries: []
      },
      lifetimeCashFlowsUsd: [],
      growth: {
        generatedAt,
        summary: {
          totalVaults: 1,
          completeVaults: 1,
          partialVaults: 0,
          isComplete: true
        },
        vaults: [
          {
            chainId: 1,
            vaultAddress: VAULT,
            status: 'ok',
            issues: [],
            baselineUsd: 100,
            baselineExposureUsdYears: 1,
            growthUnderlying: 1,
            growthUsd: 1,
            growthPct: 1,
            annualizedProtocolReturnPct: 1,
            metadata: {
              symbol: 'TST',
              decimals: '18',
              assetDecimals: '6',
              tokenAddress: ASSET
            }
          }
        ]
      }
    })

    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnPortfolio(USER, '1y')

    expect(response.growth.vaults[0]?.metadata).toMatchObject({
      decimals: 18,
      assetDecimals: 6
    })
  })

  it('serves settled history from cache with legacy chart transactions removed', async () => {
    const loadSettledContext = vi.fn(async () => settledContext)
    const cachedResponse = {
      address: USER,
      version: 'all' as const,
      timeframe: '1y' as const,
      generatedAt: '2026-07-15T00:00:00.000Z',
      summary: {
        totalVaults: 1,
        completeVaults: 1,
        partialVaults: 0,
        recommendedGrowthDisplay: 'index' as const,
        recommendedGrowthDisplayReason: 'mixed' as const,
        openBaselineCompositionUsd: { stable: 1, ethFamily: 0, other: 0 },
        isComplete: true
      },
      dataPoints: [],
      familySeries: []
    }
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      protocolReturn: {
        ...cachedResponse,
        chartTransactions: [{ date: '2026-07-14', txHash: '0xdeposit', action: 'deposit', amount: 1, symbol: 'TST' }]
      },
      lifetimeCashFlowsUsd: [],
      growth: emptyGrowthResponse(cachedResponse.generatedAt)
    })

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y', undefined, loadSettledContext)

    expect(response).toEqual(cachedResponse)
    expect(loadSettledContext).not.toHaveBeenCalled()
    expect(getSettledPpsContextMock).not.toHaveBeenCalled()
    expect(saveCachedProtocolReturnHistoryMock).not.toHaveBeenCalled()
  })

  it('caches a successful partial protocol return history calculation', async () => {
    getPPSMock.mockReturnValue(null)

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(response.summary.isComplete).toBe(false)
    expect(response.summary.totalVaults).toBe(1)
    expect(saveCachedProtocolReturnHistoryMock).toHaveBeenCalledWith(
      expect.any(Object),
      `date-${DEFAULT_LATEST_SETTLED_TIMESTAMP}`,
      [{ address: VAULT, chainId: 1 }],
      expect.objectContaining({ protocolReturn: response }),
      expect.any(Number)
    )
  })

  it('does not cache protocol return history when a price request succeeds without prices', async () => {
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(new Map())

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(response.summary.totalVaults).toBe(1)
    expect(saveCachedProtocolReturnHistoryMock).not.toHaveBeenCalled()
  })

  it('does not cache protocol return history when a historical price batch fails', async () => {
    getHistoricalPriceFetchFailedBatchesMock.mockReturnValue(1)

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(response.summary.totalVaults).toBe(1)
    expect(saveCachedProtocolReturnHistoryMock).not.toHaveBeenCalled()
  })

  it('does not cache protocol return history when a PPS request fails', async () => {
    getPpsFetchFailedVaultsMock.mockReturnValue(1)

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(saveCachedProtocolReturnHistoryMock).not.toHaveBeenCalled()
  })

  it('does not cache protocol return history when a metadata fallback fails', async () => {
    getSettledPpsContextMock.mockResolvedValue({
      ...settledContext,
      metadataFetchFailedVaults: 1
    })

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(saveCachedProtocolReturnHistoryMock).not.toHaveBeenCalled()
  })

  it('tracks nested PPS vaults as cache invalidation dependencies', async () => {
    getNestedVaultPpsIdentifiersFromPriceRequestsMock.mockReturnValue([{ chainId: 1, vaultAddress: NESTED_VAULT }])

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const response = await getHoldingsProtocolReturnHistory(USER, '1y')

    expect(saveCachedProtocolReturnHistoryMock).toHaveBeenCalledWith(
      expect.any(Object),
      `date-${DEFAULT_LATEST_SETTLED_TIMESTAMP}`,
      [
        { address: VAULT, chainId: 1 },
        { address: NESTED_VAULT, chainId: 1 }
      ],
      expect.objectContaining({ protocolReturn: response }),
      expect.any(Number)
    )
  })

  it.each(['disappears', 'recovers'])('rebuilds every growth chart when PPS %s', async (change) => {
    const firstDay = 1_800_000_000
    const secondDay = firstDay + 86_400
    const thirdDay = secondDay + 86_400
    getPPSMock.mockReturnValue(change === 'recovers' ? 0 : 1)
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay])
    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    await getHoldingsProtocolReturnHistory(USER, '1y')
    const cachedResponse = saveCachedProtocolReturnHistoryMock.mock.calls[0]![3]
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      settledDate: `date-${secondDay + 1}`,
      response: cachedResponse
    })
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay, thirdDay])
    getPPSMock.mockImplementation((_timeline: Map<number, number>, timestamp: number) =>
      change === 'disappears' && timestamp >= thirdDay ? 0 : 1
    )
    debugLogMock.mockClear()
    const result = await getHoldingsProtocolReturnHistory(USER, '1y')
    expect(result.dataPoints.map((point) => point.growthIndex)).toEqual(
      change === 'disappears' ? [null, null, null] : [100, 100, 100]
    )
    expect(result.dataPoints.map((point) => point.growthWeightUsd)).toEqual(
      change === 'disappears' ? [null, null, null] : [0, 0, 0]
    )
    expect(result.dataPoints.map((point) => point.growthWeightEth)).toEqual(
      change === 'disappears' ? [null, null, null] : [0, 0, 0]
    )
    expect(result.summary.growthIsPartial).toEqual({
      usd: change === 'disappears',
      eth: change === 'disappears',
      index: change === 'disappears'
    })
    expect(debugLogMock).toHaveBeenCalledWith(
      'protocol-return-history',
      'rebuilt protocol return history',
      expect.objectContaining({ overlapMatched: change === 'disappears' ? false : null })
    )
  })

  it('appends a missing settled date and matches a clean rebuild', async () => {
    const firstDay = 1_800_000_000
    const secondDay = firstDay + 86_400
    const thirdDay = secondDay + 86_400
    const fourthDay = thirdDay + 86_400
    const fifthDay = fourthDay + 86_400
    getPPSMock.mockImplementation(
      (_timeline: Map<number, number>, timestamp: number) =>
        1 + (Math.max(firstDay, timestamp) - firstDay) / 86_400 / 100
    )
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay, thirdDay, fourthDay])

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    await getHoldingsProtocolReturnHistory(USER, '1y')

    const firstSavedResponse = saveCachedProtocolReturnHistoryMock.mock.calls[0]?.[3]
    expect(firstSavedResponse).toBeDefined()

    generateDailyTimestampsMock.mockReturnValue([secondDay, thirdDay, fourthDay, fifthDay])
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      settledDate: `date-${fourthDay + 1}`,
      response: firstSavedResponse
    })
    saveCachedProtocolReturnHistoryMock.mockClear()

    const appended = await getHoldingsProtocolReturnHistory(USER, '1y')
    expect(appended.dataPoints.map((point) => point.timestamp)).toEqual([
      secondDay + 1,
      thirdDay + 1,
      fourthDay + 1,
      fifthDay + 1
    ])
    expect(debugLogMock).toHaveBeenCalledWith(
      'protocol-return-history',
      'appended missing protocol return dates',
      expect.objectContaining({ cachedPoints: 3, calculatedPoints: 2, overlapMatched: true })
    )

    getCachedProtocolReturnHistoryMock.mockResolvedValue(null)
    const rebuilt = await getHoldingsProtocolReturnHistory(USER, '1y')
    const withoutGeneratedAtAndAggregateIndex = (response: typeof rebuilt) => ({
      ...response,
      generatedAt: '',
      dataPoints: response.dataPoints.map((point) => ({ ...point, growthIndex: null }))
    })

    expect(withoutGeneratedAtAndAggregateIndex(appended)).toEqual(withoutGeneratedAtAndAggregateIndex(rebuilt))
    appended.dataPoints.forEach((point, index) => {
      const rebuiltGrowthIndex = rebuilt.dataPoints[index]?.growthIndex
      if (point.growthIndex === null || rebuiltGrowthIndex === null || rebuiltGrowthIndex === undefined) {
        expect(point.growthIndex).toBe(rebuiltGrowthIndex)
        return
      }
      expect(point.growthIndex).toBeCloseTo(rebuiltGrowthIndex, 10)
    })
  })

  it('rebuilds instead of appending when the replayed overlap day changed', async () => {
    const firstDay = 1_800_000_000
    const secondDay = firstDay + 86_400
    const thirdDay = secondDay + 86_400
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay])

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    await getHoldingsProtocolReturnHistory(USER, '1y')
    const cachedResponse = saveCachedProtocolReturnHistoryMock.mock.calls[0]?.[3]

    generateDailyTimestampsMock.mockReturnValue([secondDay, thirdDay])
    getPPSMock.mockImplementation((_timeline: Map<number, number>, timestamp: number) =>
      timestamp >= secondDay ? 2 : 1
    )
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      settledDate: `date-${secondDay + 1}`,
      response: cachedResponse
    })
    debugLogMock.mockClear()

    const rebuilt = await getHoldingsProtocolReturnHistory(USER, '1y')

    // The 100 deposited shares now have PPS 2, so both visible days must show $100 growth.
    expect(rebuilt.dataPoints.map((point) => point.timestamp)).toEqual([secondDay + 1, thirdDay + 1])
    expect(rebuilt.dataPoints.map((point) => point.growthWeightUsd)).toEqual([100, 100])
    expect(debugLogMock).toHaveBeenCalledWith(
      'protocol-return-history',
      'rebuilt protocol return history',
      expect.objectContaining({ cachedPoints: 0, calculatedPoints: 2, overlapMatched: false })
    )
  })

  it('updates current row prices without rebuilding unchanged cached chart history', async () => {
    const firstDay = 1_800_000_000
    const secondDay = firstDay + 86_400
    const thirdDay = secondDay + 86_400
    generateDailyTimestampsMock.mockReturnValue([firstDay, secondDay])
    getPPSMock.mockImplementation((_timeline: Map<number, number>, timestamp: number) =>
      timestamp >= secondDay ? 1.1 : 1
    )
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
            [EVENT_RECEIPT_DAY_TIMESTAMP + 86_400, 1],
            [secondDay + 1, 1]
          ])
        ],
        [WETH_PRICE_KEY, new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])]
      ])
    )

    const { getHoldingsProtocolReturnPortfolio } = await import('./pnlSimple')
    const initial = await getHoldingsProtocolReturnPortfolio(USER, '1y')
    expect(initial.growth.vaults[0]?.growthUsd).toBeCloseTo(10)
    const cachedResponse = saveCachedProtocolReturnHistoryMock.mock.calls[0]?.[3]

    generateDailyTimestampsMock.mockReturnValue([secondDay, thirdDay])
    fetchHistoricalPricesForTokenTimestampsMock.mockResolvedValue(
      new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [EVENT_RECEIPT_DAY_TIMESTAMP, 1],
            [EVENT_RECEIPT_DAY_TIMESTAMP + 86_400, 1],
            [thirdDay + 1, 2]
          ])
        ],
        [WETH_PRICE_KEY, new Map([[EVENT_RECEIPT_DAY_TIMESTAMP, 1]])]
      ])
    )
    getCachedProtocolReturnHistoryMock.mockResolvedValue({
      settledDate: `date-${secondDay + 1}`,
      response: cachedResponse
    })
    debugLogMock.mockClear()

    const updated = await getHoldingsProtocolReturnPortfolio(USER, '1y')
    expect(updated.growth.vaults[0]?.growthUsd).toBeCloseTo(20)
    expect(updated.protocolReturn.dataPoints.map((point) => point.growthWeightUsd)).toEqual([
      expect.closeTo(10),
      expect.closeTo(10)
    ])
    expect(debugLogMock).toHaveBeenCalledWith(
      'protocol-return-history',
      'appended missing protocol return dates',
      expect.objectContaining({ cachedPoints: 1, calculatedPoints: 2, overlapMatched: true })
    )
  })

  it('coalesces identical protocol return history requests while the cache lookup is in flight', async () => {
    const cachedResponse = {
      address: USER,
      version: 'all' as const,
      timeframe: '1y' as const,
      generatedAt: '2026-07-15T00:00:00.000Z',
      summary: {
        totalVaults: 0,
        completeVaults: 0,
        partialVaults: 0,
        recommendedGrowthDisplay: 'index' as const,
        recommendedGrowthDisplayReason: 'mixed' as const,
        openBaselineCompositionUsd: { stable: 0, ethFamily: 0, other: 0 },
        isComplete: true
      },
      dataPoints: [],
      familySeries: []
    }
    const cachedPortfolioResponse = {
      protocolReturn: cachedResponse,
      growth: emptyGrowthResponse(cachedResponse.generatedAt)
    }
    const cacheLookup: { resolve?: (value: typeof cachedPortfolioResponse | null) => void } = {}
    const cacheLookupPromise = new Promise<typeof cachedPortfolioResponse | null>((resolve) => {
      cacheLookup.resolve = resolve
    })
    getCachedProtocolReturnHistoryMock.mockReturnValue(cacheLookupPromise)

    const { getHoldingsProtocolReturnHistory } = await import('./pnlSimple')
    const firstRequest = getHoldingsProtocolReturnHistory(USER, '1y')
    const secondRequest = getHoldingsProtocolReturnHistory(USER, '1y')

    expect(getCachedProtocolReturnHistoryMock).toHaveBeenCalledTimes(1)
    cacheLookup.resolve?.(cachedPortfolioResponse)
    await expect(Promise.all([firstRequest, secondRequest])).resolves.toEqual([cachedResponse, cachedResponse])
    expect(getSettledPpsContextMock).not.toHaveBeenCalled()
  })
})
