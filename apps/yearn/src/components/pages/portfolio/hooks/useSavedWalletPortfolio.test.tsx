// @vitest-environment jsdom

import { useSavedWalletGrowth, useSavedWalletPortfolio } from '@pages/portfolio/hooks/useSavedWalletPortfolio'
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
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )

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
