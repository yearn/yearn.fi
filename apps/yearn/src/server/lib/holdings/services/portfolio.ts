import type { HoldingsHistoryDenomination, HoldingsHistoryTimeframe } from '@/server/lib/holdings/services/aggregator'
import { getHistoricalHoldingsChart } from '@/server/lib/holdings/services/aggregator'
import { withHoldingsProgressReporter } from '@/server/lib/holdings/services/debug'
import type {
  HoldingsPnLSimpleHistoryResponse,
  HoldingsPortfolioGrowthResponse,
  THoldingsDailyCashFlow
} from '@/server/lib/holdings/services/pnlSimple'
import { getHoldingsProtocolReturnPortfolio } from '@/server/lib/holdings/services/pnlSimple'
import { createHoldingsPortfolioProgressTracker } from '@/server/lib/holdings/services/portfolioProgress'
import {
  getSettledAddressScopedContext,
  type TSettledAddressScopedContext
} from '@/server/lib/holdings/services/settledHoldingsContext'

export interface HoldingsPortfolioBalanceResponse {
  address: string
  denomination: HoldingsHistoryDenomination
  timeframe: HoldingsHistoryTimeframe
  dataPoints: Array<{ date: string; value: number }>
  cashFlows?: THoldingsDailyCashFlow[]
  openingNetDeposits?: number | null
  netDepositsExcludedVaultCount?: number
}

export interface HoldingsPortfolioResponse {
  address: string
  version: 'all'
  denomination: HoldingsHistoryDenomination
  timeframe: HoldingsHistoryTimeframe
  balance: HoldingsPortfolioBalanceResponse
  protocolReturn: HoldingsPnLSimpleHistoryResponse
  growth: HoldingsPortfolioGrowthResponse
}

export async function getHoldingsPortfolio(
  userAddress: string,
  denomination: HoldingsHistoryDenomination = 'usd',
  timeframe: HoldingsHistoryTimeframe = '1y',
  progressId: string | null = null
): Promise<HoldingsPortfolioResponse> {
  const progressTracker = createHoldingsPortfolioProgressTracker(progressId)
  const settledContextState: { request?: Promise<TSettledAddressScopedContext> } = {}
  const getSettledContext = (): Promise<TSettledAddressScopedContext> => {
    if (settledContextState.request) {
      return settledContextState.request
    }

    const request = getSettledAddressScopedContext({ userAddress })
    settledContextState.request = request
    return request
  }
  const protocolReturnPortfolioPromise = withHoldingsProgressReporter(progressTracker.reportGrowthProgress, () =>
    getHoldingsProtocolReturnPortfolio(userAddress, timeframe, undefined, getSettledContext)
  ).then((portfolio) => {
    progressTracker.markGrowthComplete()
    return portfolio
  })
  const loadCacheValidationVaults = (): Promise<Array<{ chainId: number; vaultAddress: string }>> =>
    protocolReturnPortfolioPromise.then((portfolio) =>
      portfolio.growth.vaults.map((vault) => ({
        chainId: vault.chainId,
        vaultAddress: vault.vaultAddress
      }))
    )
  const loadCashFlowDates = (): Promise<string[]> =>
    protocolReturnPortfolioPromise.then((portfolio) => portfolio.lifetimeCashFlowsUsd?.map((flow) => flow.date) ?? [])
  const balancePromise = withHoldingsProgressReporter(progressTracker.reportBalanceProgress, () =>
    getHistoricalHoldingsChart(
      userAddress,
      denomination,
      timeframe,
      undefined,
      getSettledContext,
      loadCacheValidationVaults,
      loadCashFlowDates
    )
  ).then((balance) => {
    progressTracker.markBalanceComplete()
    return balance
  })

  try {
    const [balance, protocolReturnPortfolio] = await Promise.all([balancePromise, protocolReturnPortfolioPromise])
    await progressTracker.finish()

    const lifetimeCashFlows =
      denomination === 'usd'
        ? protocolReturnPortfolio.lifetimeCashFlowsUsd
        : protocolReturnPortfolio.lifetimeCashFlowsUsd?.map((flow) => {
            const ethPriceUsd = balance.cashFlowEthPrices?.get(flow.date)
            return ethPriceUsd && Number.isFinite(ethPriceUsd) && ethPriceUsd > 0
              ? { ...flow, inflow: flow.inflow / ethPriceUsd, outflow: flow.outflow / ethPriceUsd }
              : { ...flow, inflow: 0, outflow: 0, isComplete: false }
          })
    const firstBalanceDate = balance.dataPoints[0]?.date
    const cashFlows = lifetimeCashFlows?.filter((flow) => !firstBalanceDate || flow.date >= firstBalanceDate)
    const coverage = protocolReturnPortfolio.cashFlowCoverage
    const openingNetDeposits = lifetimeCashFlows?.reduce<number | null>(
      (netDeposits, flow) => {
        if (!firstBalanceDate || flow.date >= firstBalanceDate) {
          return netDeposits
        }
        return netDeposits !== null && flow.isComplete ? netDeposits + (flow.inflow - flow.outflow) : null
      },
      coverage?.hasIncludedVaults === false ? null : 0
    )

    return {
      address: balance.address,
      version: 'all',
      denomination,
      timeframe,
      balance: {
        address: balance.address,
        denomination: balance.denomination,
        timeframe: balance.timeframe,
        ...(cashFlows ? { cashFlows } : {}),
        ...(openingNetDeposits === undefined ? {} : { openingNetDeposits }),
        ...(coverage ? { netDepositsExcludedVaultCount: coverage.excludedVaultCount } : {}),
        dataPoints: (balance.hasActivity ? balance.dataPoints : []).map((point) => ({
          date: point.date,
          value: point.value
        }))
      },
      protocolReturn: protocolReturnPortfolio.protocolReturn,
      growth: protocolReturnPortfolio.growth
    }
  } catch (error) {
    await progressTracker.abort()
    throw error
  }
}
