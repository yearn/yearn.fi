import { demo } from '@wrapped/lib/demo'
import { buildPortfolioBreakdown, contributionArea } from '@wrapped/lib/portfolioBreakdown'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { describe, expect, it } from 'vitest'

const fixture = {
  ...demo,
  return: {
    ...demo.return,
    points: [
      { date: '2026-01-01', value: 101 },
      { date: '2026-01-02', value: 102 },
      { date: '2026-01-03', value: 103 }
    ]
  }
}
const vaultData: TStoryVaultData = {
  identities: [],
  images: {},
  performance: {
    address: fixture.address,
    generatedAt: fixture.generatedAt,
    end: '2026-01-03',
    issues: [],
    snapshots: [],
    balance: [],
    families: [
      {
        address: fixture.vaults[0]!.address,
        chainId: 1,
        label: 'USDC',
        returnPct: 3,
        drawdown: null,
        baselineDate: '2025-12-31',
        endDate: '2026-01-03',
        contributionPp: 2,
        contributionPoints: [
          { date: '2025-12-31', value: 0 },
          { date: '2026-01-01', value: 0.3 },
          { date: '2026-01-03', value: 2 }
        ],
        points: []
      }
    ]
  }
}
describe('portfolio breakdown', () => {
  it('keeps first-day gains, preserves gaps, and reconciles to the same index', () => {
    const breakdown = buildPortfolioBreakdown(fixture, vaultData)!
    expect(breakdown.data.map((point) => point.date)).toEqual(fixture.return.points.map((point) => point.date))
    expect(breakdown.data[0]?.vault_0).toBeCloseTo(0.3)
    expect(breakdown.data[1]?.vault_0).toBeNull()
    expect(breakdown.data[1]?.other).toBe(2)
    expect(breakdown.data[2]?.other).toBe(1)
    expect(contributionArea(breakdown.data, 'vault_0', breakdown.domain)).toBe('')
  })
  it('matches earnings by vault and closing date and keeps the known Other subtotal', () => {
    const results = demo.highlights!.vaultResults!
    const history = {
      dates: ['2026-01-03', '2026-01-04'],
      vaults: [
        { ...demo.vaults[1]!, values: [-5, 99] },
        { ...demo.vaults[0]!, values: [0, 99] }
      ]
    }
    const payload = {
      ...fixture,
      highlights: { ...demo.highlights!, vaultResults: { ...results, earnings: { ...results.earnings, history } } }
    }
    expect(buildPortfolioBreakdown(payload, vaultData)?.series.map((entry) => entry.earningsLabel)).toEqual([
      '$0.00',
      '-$5.00'
    ])
    expect(buildPortfolioBreakdown({ ...fixture, highlights: undefined }, vaultData)?.series[0]?.earningsLabel).toBe(
      'Unavailable'
    )
  })
  it('shows fictional data only in the demo', () => {
    expect(buildPortfolioBreakdown(fixture)).toBeNull()
    expect(buildPortfolioBreakdown(demo, undefined, true)?.series).toHaveLength(3)
  })
})
