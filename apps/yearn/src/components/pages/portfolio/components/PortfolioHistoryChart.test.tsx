// @vitest-environment jsdom

import { PortfolioHistoryChart, PortfolioHistoryChartControls } from '@pages/portfolio/components/PortfolioHistoryChart'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@hooks/usePlausible', () => ({ usePlausible: () => vi.fn() }))
vi.mock('@shared/contexts/useWeb3', () => ({ useWeb3: () => ({ address: '0x123' }) }))
vi.mock('@shared/contexts/useYearn', () => ({ useYearn: () => ({ allVaults: {} }) }))
vi.mock('@pages/portfolio/components/PortfolioGrowthContributionsChart', () => ({
  PortfolioGrowthContributionsChart: ({ totalPoints }: { totalPoints: Array<{ isEstimated?: boolean }> }) => (
    <div>{`Contribution chart:${totalPoints.some((point) => point.isEstimated) ? 'estimated' : 'exact'}`}</div>
  )
}))
vi.mock('@pages/portfolio/components/PortfolioGrowthIndexChart', () => ({
  PortfolioGrowthIndexChart: () => <div>{'Index chart'}</div>
}))
vi.mock('@pages/portfolio/components/PortfolioHistoryBreakdownModal', () => ({
  PortfolioHistoryBreakdownModal: () => null
}))

const props: ComponentProps<typeof PortfolioHistoryChart> = {
  balanceData: null,
  protocolReturnData: [
    {
      date: '2026-01-01',
      growthWeightUsd: 100,
      growthWeightEth: 1,
      protocolReturnPct: 1,
      annualizedProtocolReturnPct: 10,
      growthIndex: 101
    }
  ],
  protocolReturnSummary: {
    totalVaults: 2,
    completeVaults: 1,
    partialVaults: 1,
    recommendedGrowthDisplay: 'eth',
    recommendedGrowthDisplayReason: 'eth_dominant',
    openBaselineCompositionUsd: { stable: 0, ethFamily: 100, other: 0 },
    isComplete: false
  },
  protocolReturnFamilySeries: [],
  denomination: 'usd',
  timeframe: '1y',
  activeTab: 'growth',
  growthDisplayModeOverride: 'eth',
  onGrowthDisplayModeOverrideChange: vi.fn(),
  balanceIsLoading: false,
  protocolReturnIsLoading: false
}

it.each([undefined, 1])('shows cash-flow coverage in the tooltip (excluded vaults: %s)', async (excludedVaultCount) => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 180))
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400)
  const { container, unmount } = render(
    <PortfolioHistoryChart
      {...props}
      activeTab={'balance'}
      openingNetDeposits={8_000}
      netDepositsExcludedVaultCount={excludedVaultCount}
      balanceData={[
        { date: '2026-01-01', value: 7_900 },
        { date: '2026-01-02', value: 11_200 },
        { date: '2026-01-03', value: 11_300 }
      ]}
      cashFlows={[
        { date: '2026-01-02', inflow: 1_500, outflow: 200, isComplete: true },
        { date: '2026-01-03', inflow: 0, outflow: 0, isComplete: false }
      ]}
    />
  )
  try {
    const charts = container.querySelectorAll<HTMLElement>('.recharts-wrapper')
    expect(charts).toHaveLength(1)
    const chart = charts[0]!
    expect(chart.closest('section')?.style.minHeight).toBe('')
    expect(chart.querySelector('.recharts-xAxis')).toBeTruthy()
    expect(chart.querySelector('.recharts-line-curve[stroke-dasharray="4 5"]')).toBeTruthy()

    fireEvent.mouseMove(chart, { clientX: 20, clientY: 40 })
    await waitFor(() => expect(screen.getByText('$8,000.00')).toBeTruthy())
    if (excludedVaultCount) {
      expect(screen.getByText('Net deposits · 1 vault excluded')).toBeTruthy()
      expect(screen.getByText('1 vault excluded from net deposits.')).toBeTruthy()
      expect(screen.queryByText('−$100.00')).toBeNull()
    } else {
      expect(screen.getByText('−$100.00')).toBeTruthy()
    }

    fireEvent.mouseMove(chart, { clientX: 196, clientY: 40 })
    await waitFor(() => expect(screen.getByText('$9,300.00')).toBeTruthy())
    if (excludedVaultCount) {
      expect(screen.queryByText('Gain / loss')).toBeNull()
      expect(screen.queryByText('+$1,900.00')).toBeNull()
    } else {
      expect(screen.getByText('Gain / loss')).toBeTruthy()
      expect(screen.getByText('+$1,900.00')).toBeTruthy()
    }
    expect(screen.getByText('$11,200.00')).toBeTruthy()
    expect(screen.queryByText('Change that day')).toBeNull()
    expect(screen.queryByText('Change excluding flows')).toBeNull()
    expect(screen.queryByText('Money in')).toBeNull()
    expect(screen.queryByText('Money out')).toBeNull()

    fireEvent.mouseMove(chart, { clientX: 370, clientY: 40 })
    await waitFor(() => expect(screen.getByText('Some flows couldn’t be valued.')).toBeTruthy())
    expect(screen.queryByText('Gain / loss')).toBeNull()
    expect(screen.queryByText('$9,300.00')).toBeNull()
  } finally {
    unmount()
    bounds.mockRestore()
    width.mockRestore()
    vi.unstubAllGlobals()
  }
})

describe('portfolio growth pricing availability', () => {
  it.each(['usd', 'eth', 'index'] as const)(
    'uses the server coverage flag for %s even without named series',
    (mode) => {
      const label = mode === 'index' ? 'Index' : mode.toUpperCase()
      const summary = {
        ...props.protocolReturnSummary!,
        isComplete: true,
        growthIsPartial: { usd: false, eth: false, index: false, [mode]: true }
      }
      const html = renderToStaticMarkup(
        <PortfolioHistoryChart {...props} protocolReturnSummary={summary} growthDisplayModeOverride={mode} />
      )

      expect(html).toContain(`Some vaults could not be valued. ${label} data may be partial.`)
      expect(html).not.toContain('vault excluded')
      expect(html).toContain('Contribution chart')
    }
  )

  it.each(['usd', 'eth', 'index'] as const)(
    'explains fully unavailable %s valuation without switching charts',
    (mode) => {
      const label = mode === 'index' ? 'Index' : mode.toUpperCase()
      const html = renderToStaticMarkup(
        <PortfolioHistoryChart
          {...props}
          growthDisplayModeOverride={mode}
          protocolReturnSummary={{
            ...props.protocolReturnSummary!,
            growthIsPartial: { usd: true, eth: true, index: true }
          }}
          protocolReturnData={[
            {
              ...props.protocolReturnData![0]!,
              growthWeightUsd: null,
              growthWeightEth: null,
              growthIndex: null
            }
          ]}
        />
      )

      expect(html).toContain(`${label} growth unavailable: vault valuation data is incomplete.`)
      expect(html).not.toContain('Contribution chart')
    }
  )

  it('keeps ETH available in the growth selector', () => {
    const html = renderToStaticMarkup(
      <PortfolioHistoryChartControls
        activeTab={'growth'}
        onActiveTabChange={vi.fn()}
        denomination={'usd'}
        onDenominationChange={vi.fn()}
        timeframe={'1y'}
        onTimeframeChange={vi.fn()}
        resolvedGrowthDisplayMode={'eth'}
        onGrowthDisplayModeOverrideChange={vi.fn()}
      />
    )

    expect(html).toContain('<option value="eth" selected="">ETH</option>')
  })

  it.each(['usd', 'eth', 'index'] as const)(
    'does not infer %s coverage from the row summary or missing points',
    (mode) => {
      const html = renderToStaticMarkup(
        <PortfolioHistoryChart
          {...props}
          growthDisplayModeOverride={mode}
          protocolReturnSummary={{
            ...props.protocolReturnSummary!,
            growthIsPartial: { usd: false, eth: false, index: false }
          }}
          protocolReturnData={[
            ...props.protocolReturnData!,
            {
              ...props.protocolReturnData![0]!,
              date: '2026-01-02',
              growthWeightUsd: null,
              growthWeightEth: null,
              growthIndex: null
            }
          ]}
        />
      )

      expect(html).not.toContain('data may be partial.')
      expect(html).toContain('Contribution chart')
    }
  )

  it('renders complete receipt-weighted growth as exact', () => {
    const html = renderToStaticMarkup(<PortfolioHistoryChart {...props} growthDisplayModeOverride={'usd'} />)

    expect(html).toContain('Contribution chart:exact')
  })

  it('does not show growth coverage warnings on Balance', () => {
    const html = renderToStaticMarkup(
      <PortfolioHistoryChart
        {...props}
        activeTab={'balance'}
        growthDisplayModeOverride={'index'}
        protocolReturnSummary={{
          ...props.protocolReturnSummary!,
          growthIsPartial: { usd: true, eth: true, index: true }
        }}
      />
    )

    expect(html).not.toContain('data may be partial.')
    expect(html).not.toContain('growth unavailable')
  })

  it.each([false, true])('uses USD coverage for Annualized: partial=%s', (usd) => {
    const html = renderToStaticMarkup(
      <PortfolioHistoryChart
        {...props}
        activeTab={'annualized'}
        protocolReturnSummary={{
          ...props.protocolReturnSummary!,
          growthIsPartial: { usd, eth: true, index: usd }
        }}
      />
    )

    expect(html.includes('Some vaults could not be valued. Annualized return data may be partial.')).toBe(usd)
    expect(html).not.toContain('No annualized return history available')
  })

  it('explains an Annualized chart with no included valuations', () => {
    const html = renderToStaticMarkup(
      <PortfolioHistoryChart
        {...props}
        activeTab={'annualized'}
        protocolReturnSummary={{
          ...props.protocolReturnSummary!,
          growthIsPartial: { usd: true, eth: true, index: true }
        }}
        protocolReturnData={[{ ...props.protocolReturnData![0]!, annualizedProtocolReturnPct: null }]}
      />
    )

    expect(html).toContain('Annualized return unavailable: vault valuation data is incomplete.')
  })
})
