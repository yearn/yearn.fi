import { demo } from '@wrapped/lib/demo'
import { buildPortfolioBreakdown } from '@wrapped/lib/portfolioBreakdown'
import { describe, expect, it } from 'vitest'

describe('portfolio growth in USD', () => {
  it('adds covered vault earnings, including losses, and distinguishes missing values from zero', () => {
    const highlights = demo.highlights!
    const results = highlights.vaultResults!
    const dates = ['2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03']
    const vaults = [
      { ...demo.vaults[0]!, values: [0, null, -4, -2] },
      { ...demo.vaults[1]!, values: [0, null, null, 6] }
    ]
    const breakdown = buildPortfolioBreakdown({
      ...demo,
      highlights: {
        ...highlights,
        vaultResults: {
          ...results,
          vaultCount: 2,
          earnings: { ...results.earnings, covered: 2, totalUsd: 4, history: { dates, vaults } }
        }
      }
    })!
    expect(breakdown.totalPoints.map(({ value, coverage }) => [value, coverage])).toEqual([
      [0, 'complete'],
      [null, 'unavailable'],
      [-4, 'partial'],
      [4, 'complete']
    ])
    expect(breakdown.data.at(-1)).toMatchObject({ vault_0: 6, vault_1: -2 })
    expect(breakdown.domain[0]).toBeLessThan(0)
  })
  it('does not substitute an index when the producer has no USD history', () => {
    expect(buildPortfolioBreakdown({ ...demo, highlights: undefined })).toBeNull()
    const breakdown = buildPortfolioBreakdown(demo)!
    expect(breakdown.totalPoints.at(-1)?.value).toBeCloseTo(demo.highlights!.vaultResults!.earnings.totalUsd!)
  })
})
