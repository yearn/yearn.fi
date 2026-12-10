import { beforeEach, describe, expect, it, vi } from 'vitest'

const getHistoricalHoldingsChartMock = vi.fn()
const getHoldingsProtocolReturnPortfolioMock = vi.fn()
const getSettledAddressScopedContextMock = vi.fn()
const updateHoldingsProgressMock = vi.fn()

vi.mock('./aggregator', () => ({
  getHistoricalHoldingsChart: getHistoricalHoldingsChartMock
}))

vi.mock('./pnlSimple', () => ({
  getHoldingsProtocolReturnPortfolio: getHoldingsProtocolReturnPortfolioMock
}))

vi.mock('./settledHoldingsContext', () => ({
  getSettledAddressScopedContext: getSettledAddressScopedContextMock
}))

vi.mock('@/server/lib/holdings/services/progress', () => ({
  updateHoldingsProgress: updateHoldingsProgressMock
}))

const USER = '0x1111111111111111111111111111111111111111'
const VAULT = '0x2222222222222222222222222222222222222222'

describe('getHoldingsPortfolio', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    updateHoldingsProgressMock.mockResolvedValue(undefined)
  })

  it('preserves cached responses without constructing the deferred settled context', async () => {
    const protocolReturn = {
      address: USER,
      version: 'all' as const,
      timeframe: 'all' as const,
      generatedAt: '2026-08-14T00:00:00.000Z',
      summary: {
        totalVaults: 1,
        completeVaults: 1,
        partialVaults: 0,
        recommendedGrowthDisplay: 'usd' as const,
        recommendedGrowthDisplayReason: 'stable_dominant' as const,
        openBaselineCompositionUsd: { stable: 100, ethFamily: 0, other: 0 },
        isComplete: true
      },
      dataPoints: [
        {
          date: '2026-08-13',
          timestamp: 1_755_043_199,
          growthWeightUsd: 5,
          growthWeightEth: 0.001,
          protocolReturnPct: 5,
          annualizedProtocolReturnPct: 10,
          growthIndex: 105
        }
      ],
      familySeries: []
    }
    const growth = {
      generatedAt: protocolReturn.generatedAt,
      summary: { totalVaults: 1, completeVaults: 1, partialVaults: 0, isComplete: true },
      vaults: [
        {
          chainId: 1,
          vaultAddress: VAULT,
          status: 'ok' as const,
          issues: [],
          baselineUsd: 100,
          baselineExposureUsdYears: 0.5,
          growthUnderlying: 5,
          growthUsd: 5,
          growthPct: 5,
          annualizedProtocolReturnPct: 10,
          metadata: {
            symbol: 'yvUSDC',
            decimals: 18,
            assetDecimals: 6,
            tokenAddress: '0x3333333333333333333333333333333333333333'
          }
        }
      ]
    }
    getSettledAddressScopedContextMock.mockResolvedValue({ address: USER })
    getHistoricalHoldingsChartMock.mockResolvedValue({
      address: USER,
      periodDays: 2,
      timeframe: 'all',
      denomination: 'eth',
      hasActivity: true,
      cashFlowEthPrices: new Map([
        ['2026-08-11', 1_000],
        ['2026-08-13', 2_000]
      ]),
      dataPoints: [
        { date: '2026-08-12', timestamp: 1_754_956_799, value: 1 },
        { date: '2026-08-13', timestamp: 1_755_043_199, value: 1.1 }
      ]
    })
    getHoldingsProtocolReturnPortfolioMock.mockResolvedValue({
      protocolReturn,
      growth,
      lifetimeCashFlowsUsd: [
        { date: '2026-08-11', inflow: 1_000, outflow: 100, isComplete: true },
        { date: '2026-08-12', inflow: 200, outflow: 0, isComplete: true },
        { date: '2026-08-13', inflow: 400, outflow: 200, isComplete: true }
      ]
    })

    const { getHoldingsPortfolio } = await import('./portfolio')
    const response = await getHoldingsPortfolio(USER, 'eth', 'all')

    expect(response).toEqual({
      address: USER,
      version: 'all',
      denomination: 'eth',
      timeframe: 'all',
      balance: {
        address: USER,
        denomination: 'eth',
        timeframe: 'all',
        openingNetDeposits: 0.9,
        cashFlows: [
          { date: '2026-08-12', inflow: 0, outflow: 0, isComplete: false },
          { date: '2026-08-13', inflow: 0.2, outflow: 0.1, isComplete: true }
        ],
        dataPoints: [
          { date: '2026-08-12', value: 1 },
          { date: '2026-08-13', value: 1.1 }
        ]
      },
      protocolReturn,
      growth
    })
    expect(getHistoricalHoldingsChartMock).toHaveBeenCalledWith(
      USER,
      'eth',
      'all',
      undefined,
      expect.any(Function),
      expect.any(Function),
      expect.any(Function)
    )
    expect(getHoldingsProtocolReturnPortfolioMock).toHaveBeenCalledWith(USER, 'all', undefined, expect.any(Function))
    expect(getSettledAddressScopedContextMock).not.toHaveBeenCalled()
    expect(getHistoricalHoldingsChartMock.mock.calls[0]?.[4]).toBe(
      getHoldingsProtocolReturnPortfolioMock.mock.calls[0]?.[3]
    )
    const loadCacheValidationVaults = getHistoricalHoldingsChartMock.mock.calls[0]?.[5] as () => Promise<unknown>
    await expect(loadCacheValidationVaults()).resolves.toEqual([{ chainId: 1, vaultAddress: VAULT }])
    const loadCashFlowDates = getHistoricalHoldingsChartMock.mock.calls[0]?.[6] as () => Promise<string[]>
    await expect(loadCashFlowDates()).resolves.toEqual(['2026-08-11', '2026-08-12', '2026-08-13'])
  })

  it.each([false, true])('preserves zero balances only when the wallet has activity: %s', async (hasActivity) => {
    getHistoricalHoldingsChartMock.mockResolvedValue({
      address: USER,
      periodDays: 1,
      timeframe: '1y',
      denomination: 'usd',
      hasActivity,
      dataPoints: [{ date: '2026-08-13', timestamp: 1_755_043_199, value: 0 }]
    })
    getHoldingsProtocolReturnPortfolioMock.mockResolvedValue({
      protocolReturn: { dataPoints: [] },
      growth: { vaults: [] }
    })

    const { getHoldingsPortfolio } = await import('@/server/lib/holdings/services/portfolio')
    const response = await getHoldingsPortfolio(USER)

    expect(response.balance.dataPoints).toEqual(hasActivity ? [{ date: '2026-08-13', value: 0 }] : [])
  })

  it.each([true, false])(
    'reports cash-flow coverage in the balance response (included vaults: %s)',
    async (included) => {
      getHistoricalHoldingsChartMock.mockResolvedValue({
        address: USER,
        hasActivity: true,
        dataPoints: [{ date: '2026-08-13', value: 200 }]
      })
      getHoldingsProtocolReturnPortfolioMock.mockResolvedValue({
        protocolReturn: { dataPoints: [] },
        growth: { vaults: [] },
        lifetimeCashFlowsUsd: included ? [{ date: '2026-08-12', inflow: 100, outflow: 20, isComplete: true }] : [],
        cashFlowCoverage: { excludedVaultCount: 1, hasIncludedVaults: included }
      })

      const { getHoldingsPortfolio } = await import('@/server/lib/holdings/services/portfolio')
      const response = await getHoldingsPortfolio(USER)

      expect(response.balance).toMatchObject({
        openingNetDeposits: included ? 80 : null,
        netDepositsExcludedVaultCount: 1,
        cashFlows: [],
        dataPoints: [{ date: '2026-08-13', value: 200 }]
      })
    }
  )

  it('constructs the shared settled context once when both cold paths request it', async () => {
    const generatedAt = '2026-08-14T00:00:00.000Z'
    getSettledAddressScopedContextMock.mockResolvedValue({ address: USER })
    getHistoricalHoldingsChartMock.mockImplementation(async (...args: unknown[]) => {
      await (args[4] as () => Promise<unknown>)()
      const { reportHoldingsProgress } = await import('@/server/lib/holdings/services/debug')
      reportHoldingsProgress(76, 'Fetched historical token prices')
      return {
        address: USER,
        periodDays: 1,
        timeframe: '1y',
        denomination: 'usd',
        hasActivity: true,
        dataPoints: [{ date: '2026-08-13', timestamp: 1_755_043_199, value: 100 }]
      }
    })
    getHoldingsProtocolReturnPortfolioMock.mockImplementation(async (...args: unknown[]) => {
      await (args[3] as () => Promise<unknown>)()
      const { reportHoldingsProgress } = await import('@/server/lib/holdings/services/debug')
      reportHoldingsProgress(52, 'Prepared historical price requests')
      return {
        protocolReturn: {
          address: USER,
          version: 'all',
          timeframe: '1y',
          generatedAt,
          summary: {
            totalVaults: 0,
            completeVaults: 0,
            partialVaults: 0,
            recommendedGrowthDisplay: 'index',
            recommendedGrowthDisplayReason: 'mixed',
            openBaselineCompositionUsd: { stable: 0, ethFamily: 0, other: 0 },
            isComplete: true
          },
          dataPoints: [],
          familySeries: []
        },
        growth: {
          generatedAt,
          summary: { totalVaults: 0, completeVaults: 0, partialVaults: 0, isComplete: true },
          vaults: []
        }
      }
    })

    const { getHoldingsPortfolio } = await import('./portfolio')
    await getHoldingsPortfolio(USER, 'usd', '1y', 'portfolio:test')

    expect(getSettledAddressScopedContextMock).toHaveBeenCalledTimes(1)
    expect(getSettledAddressScopedContextMock).toHaveBeenCalledWith({ userAddress: USER })
    expect(updateHoldingsProgressMock).toHaveBeenLastCalledWith('portfolio:test', {
      progress: 98,
      message: 'Saving and finalizing portfolio history',
      detail: null
    })
  })
})
