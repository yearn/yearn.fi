import {
  portfolioBreakdownResponseSchema,
  portfolioBundleGrowthSchema,
  type TPortfolioHistoryDenomination,
  type TPortfolioHistoryTimeframe
} from '@pages/portfolio/types/api'
import { useQueries, useQuery } from '@tanstack/react-query'
import type { Address } from 'viem'
import { z } from 'zod'
import { coveredHoldingsHistorySchema } from '@/types/holdingsHistory'

type TWalletRequest = RequestInit & { signal: AbortSignal }

async function requestWalletData(path: string, request: TWalletRequest): Promise<unknown> {
  const response = await fetch(`/api/holdings/${path}`, request)
  if (!response.ok) throw new Error('Wallet data is temporarily unavailable.')
  return response.json()
}

function createWalletDataFetcher(concurrency: number) {
  const pending: Array<() => Promise<void>> = []
  const active = { count: 0 }

  function startNextRequest() {
    if (active.count >= concurrency) return
    const run = pending.shift()
    if (!run) return
    active.count += 1
    void run().finally(() => {
      active.count -= 1
      startNextRequest()
    })
  }

  return (path: string, request: TWalletRequest): Promise<unknown> =>
    new Promise((resolve, reject) => {
      pending.push(async () => {
        try {
          request.signal.throwIfAborted()
          resolve(await requestWalletData(path, request))
        } catch (error) {
          reject(error)
        }
      })
      startNextRequest()
    })
}

const fetchWalletData = createWalletDataFetcher(3)
// Growth can take minutes. Keep it from filling the balance and breakdown queue.
const fetchGrowth = createWalletDataFetcher(2)

function verifyAddress(data: { address: string }, requestedAddress: Address) {
  if (data.address.toLowerCase() !== requestedAddress.toLowerCase())
    throw new Error('Wallet data did not match the requested address.')
}

export function usePortfolioSettledDay() {
  return useQuery({
    queryKey: ['holdings-settled-day'],
    queryFn: async ({ signal }) => {
      const data = await requestWalletData('settled-day', { signal })
      return z.object({ date: z.iso.date() }).parse(data).date
    },
    staleTime: 30_000,
    refetchInterval: 30_000
  })
}

export function useSettledWalletBreakdowns(
  addresses: readonly Address[],
  date: string | undefined,
  latestSettledDate: string | undefined,
  denomination: TPortfolioHistoryDenomination,
  showHiddenVaults = false
) {
  const isLatestUsd = date === latestSettledDate && denomination === 'usd'
  return useQueries({
    queries: addresses.map((address) => ({
      queryKey: isLatestUsd
        ? ['saved-wallet-positions', address, date, showHiddenVaults]
        : ['saved-wallet-breakdown', address, date, denomination, showHiddenVaults],
      enabled: Boolean(date),
      queryFn: async ({ signal }) => {
        // The latest breakdown reuses the same settled event snapshot as history.
        const params = new URLSearchParams({ address })
        if (date && !isLatestUsd) {
          params.set('date', date)
          params.set('coverage', '1')
          if (denomination === 'eth') params.set('denomination', denomination)
        }
        if (showHiddenVaults) params.set('includeHidden', '1')
        const data = portfolioBreakdownResponseSchema.parse(await fetchWalletData(`breakdown?${params}`, { signal }))
        verifyAddress(data, address)
        if (data.date !== date) throw new Error('Wallet data did not match the requested settled date.')
        return data
      },
      staleTime: 5 * 60 * 1000,
      retry: false
    }))
  })
}

export function useSavedWalletPortfolio(
  addresses: Address[],
  date: string | undefined,
  denomination: TPortfolioHistoryDenomination,
  timeframe: TPortfolioHistoryTimeframe,
  showHiddenVaults: boolean
) {
  const positions = useSettledWalletBreakdowns(addresses, date, date, 'usd', showHiddenVaults)
  const history = useQueries({
    queries: addresses.map((address) => ({
      queryKey: ['saved-wallet-history', address, date, denomination, timeframe],
      enabled: Boolean(date),
      queryFn: async ({ signal }) => {
        const data = coveredHoldingsHistorySchema.parse(
          await fetchWalletData(`history?${new URLSearchParams({ address, coverage: '1', denomination, timeframe })}`, {
            signal
          })
        )
        verifyAddress(data, address)
        if (data.denomination !== denomination || data.timeframe !== timeframe)
          throw new Error('Wallet history did not match the requested series.')
        if (data.dataPoints.at(-1)?.date !== date) throw new Error('The latest settled balance history is unavailable.')
        return data
      },
      staleTime: 5 * 60 * 1000,
      retry: false
    }))
  })
  const growth = useSavedWalletGrowth(addresses, date, timeframe)
  return { positions, history, growth }
}

export function useSavedWalletGrowth(
  addresses: readonly Address[],
  date: string | undefined,
  timeframe: TPortfolioHistoryTimeframe,
  enabled = true
) {
  const members = addresses.toSorted()
  return useQuery({
    queryKey: ['saved-bundle-growth', members, date, timeframe],
    staleTime: 60 * 60 * 1000,
    retry: false,
    enabled: enabled && Boolean(date) && members.length > 0,
    queryFn: async ({ signal }) => {
      const data = portfolioBundleGrowthSchema.parse(
        await fetchGrowth('bundle-growth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ addresses: members, timeframe }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(5 * 60 * 1000)])
        })
      )
      const last = data.protocolReturn.dataPoints.at(-1)
      if (
        data.addresses.join(',') !== members.join(',') ||
        data.protocolReturn.timeframe !== timeframe ||
        (last && last.date !== date)
      ) {
        throw new Error('Bundle growth did not match the selected wallets or settled date.')
      }
      return data
    }
  })
}
