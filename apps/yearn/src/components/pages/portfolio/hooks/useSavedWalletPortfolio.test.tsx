// @vitest-environment jsdom

import {
  useSavedWalletGrowth,
  useSavedWalletPortfolio,
  useSettledWalletBreakdowns
} from '@pages/portfolio/hooks/useSavedWalletPortfolio'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const WALLETS = [
  '0x1111111111111111111111111111111111111111',
  '0x2222222222222222222222222222222222222222',
  '0x3333333333333333333333333333333333333333'
] as const
const DATE = '2026-12-10'

function wrapWithClient(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

function breakdown(date: string) {
  return {
    address: WALLETS[0],
    version: 'all',
    date,
    timestamp: 1,
    summary: {
      totalVaults: 0,
      vaultsWithShares: 0,
      totalUsdValue: 0,
      missingMetadata: 0,
      missingPps: 0,
      missingPrice: 0
    },
    vaults: [],
    issues: { missingMetadata: [], missingPps: [], missingPrice: [] }
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('starts new history requests without waiting for queued growth requests', async () => {
  const growth = Promise.withResolvers<Response>()
  const fetcher = vi.fn((url: string) =>
    url.endsWith('/bundle-growth')
      ? growth.promise
      : Promise.resolve(Response.json({ error: 'fixture' }, { status: 503 }))
  )
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient()
  const wrapper = wrapWithClient(client)

  try {
    renderHook(
      () => {
        useSavedWalletGrowth([WALLETS[0]], DATE, '1y')
        useSavedWalletGrowth([WALLETS[1]], DATE, '1y')
        useSavedWalletGrowth([WALLETS[2]], DATE, '1y')
      },
      { wrapper }
    )

    await waitFor(() => expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/bundle-growth'))).toHaveLength(2))
    const { rerender } = renderHook(
      ({ denomination }: { denomination: 'usd' | 'eth' }) =>
        useSavedWalletPortfolio([...WALLETS], DATE, denomination, '1y', false),
      { wrapper, initialProps: { denomination: 'usd' } }
    )

    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url.includes('/history?') && url.includes('denomination=usd'))
      ).toHaveLength(3)
    )
    rerender({ denomination: 'eth' })
    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url.includes('/history?') && url.includes('denomination=eth'))
      ).toHaveLength(3)
    )
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/bundle-growth'))).toHaveLength(2)
  } finally {
    cleanup()
    client.clear()
    growth.resolve(Response.json({ error: 'fixture' }, { status: 503 }))
  }
})

it('reuses the latest USD positions query when opening the breakdown', async () => {
  const response = breakdown(DATE)
  const fetcher = vi.fn(async (url: string) =>
    url.includes('/breakdown?') ? Response.json(response) : new Response(null, { status: 503 })
  )
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient()
  const wrapper = wrapWithClient(client)
  const { result: portfolio } = renderHook(() => useSavedWalletPortfolio([WALLETS[0]], DATE, 'usd', '1y', false), {
    wrapper
  })
  await waitFor(() => expect(portfolio.current.positions[0]?.data).toEqual(response))

  const { result } = renderHook(() => useSettledWalletBreakdowns([WALLETS[0]], DATE, DATE, 'usd'), { wrapper })
  expect(result.current[0]?.data).toEqual(response)
  expect(fetcher.mock.calls.filter(([url]) => url.includes('/breakdown?'))).toEqual([
    [`/api/holdings/breakdown?address=${WALLETS[0]}`, expect.objectContaining({ signal: expect.any(AbortSignal) })]
  ])
})

it.each([
  { date: '2026-12-03', denomination: 'usd', suffix: '' },
  { date: DATE, denomination: 'eth', suffix: '&denomination=eth' }
] as const)('requests coverage for a $denomination breakdown on $date', async ({ date, denomination, suffix }) => {
  const response = denomination === 'eth' ? { ...breakdown(date), ethPriceUsd: 3_000 } : breakdown(date)
  const fetcher = vi.fn(async (_url: string) => Response.json(response))
  vi.stubGlobal('fetch', fetcher)
  const { result } = renderHook(() => useSettledWalletBreakdowns([WALLETS[0]], date, DATE, denomination), {
    wrapper: wrapWithClient(new QueryClient())
  })
  await waitFor(() => expect(result.current[0]?.data).toEqual(response))
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    `/api/holdings/breakdown?address=${WALLETS[0]}&date=${date}&coverage=1${suffix}`,
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  )
})
