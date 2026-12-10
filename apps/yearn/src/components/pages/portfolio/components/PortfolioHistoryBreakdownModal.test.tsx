import { PortfolioHistoryBreakdownModal } from '@pages/portfolio/components/PortfolioHistoryBreakdownModal'
import { usePortfolioBreakdown } from '@pages/portfolio/hooks/usePortfolioBreakdown'
import type { TPortfolioBreakdownResponse, TPortfolioBreakdownVault } from '@pages/portfolio/types/api'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('@headlessui/react', () => {
  const passthrough = ({ children }: { children: ReactNode }) => <>{children}</>
  return {
    Dialog: Object.assign(passthrough, { Panel: passthrough, Title: passthrough }),
    Transition: passthrough,
    TransitionChild: passthrough
  }
})
vi.mock('@hooks/usePlausible', () => ({ usePlausible: () => vi.fn() }))
vi.mock('@pages/portfolio/hooks/usePortfolioBreakdown', () => ({ usePortfolioBreakdown: vi.fn() }))
vi.mock('@shared/components/TokenLogo', () => ({ TokenLogo: () => null }))
vi.mock('@shared/contexts/useYearn', () => ({ useYearn: () => ({ allVaults: {} }) }))

it('shows historical asset amounts and falls back to shares when the conversion is unavailable', () => {
  const vault: TPortfolioBreakdownVault = {
    chainId: 1,
    vaultAddress: '0x0000000000000000000000000000000000000001',
    shares: '100000000',
    sharesFormatted: 100,
    pricePerShare: 1.2,
    tokenPrice: 0,
    usdValue: 0,
    metadata: { symbol: 'USDC', decimals: 6, tokenAddress: '0x0000000000000000000000000000000000000004' },
    status: 'missing_price'
  }
  const data: TPortfolioBreakdownResponse = {
    address: '0x0000000000000000000000000000000000000005',
    version: 'all',
    date: '2026-01-01',
    timestamp: 1_767_225_600,
    summary: {
      totalVaults: 3,
      vaultsWithShares: 3,
      totalUsdValue: 0,
      missingMetadata: 1,
      missingPps: 1,
      missingPrice: 1
    },
    vaults: [
      vault,
      {
        ...vault,
        vaultAddress: '0x0000000000000000000000000000000000000002',
        sharesFormatted: 15,
        pricePerShare: null,
        status: 'missing_pps'
      },
      {
        ...vault,
        vaultAddress: '0x0000000000000000000000000000000000000003',
        sharesFormatted: 25,
        metadata: null,
        status: 'missing_metadata'
      }
    ],
    issues: { missingMetadata: [], missingPps: [], missingPrice: [] }
  }
  vi.mocked(usePortfolioBreakdown).mockReturnValue({ data, isLoading: false, error: null })

  const html = renderToStaticMarkup(<PortfolioHistoryBreakdownModal date={data.date} isOpen onClose={vi.fn()} />)

  expect(html).toContain('120 USDC')
  expect(html).toContain('15 shares')
  expect(html).not.toContain('25 shares')
})
