import { mockAccounting as a, mockMonths, mockPath, mockVaults, screenIdeas } from '@wrapped/lib/performanceMockups'
import { describe, expect, it } from 'vitest'

describe('illustrative financial screens', () => {
  it('reconciles every vault and the aggregate bridge', () => {
    mockVaults.forEach((v) => {
      expect(v.opening + v.deposits - v.withdrawals + v.earned).toBe(v.closing)
      expect(v.yield + v.price).toBe(v.earned)
    })
    expect(a.opening + a.deposits - a.withdrawals + a.earnings).toBe(a.closing)
    ;(['opening', 'deposits', 'withdrawals', 'closing'] as const).forEach((key) => {
      expect(mockVaults.reduce((sum, v) => sum + v[key], 0)).toBe(a[key])
    })
    expect(mockVaults.reduce((sum, v) => sum + v.earned, 0)).toBe(a.earnings)
    expect(a.yield + a.price).toBe(a.earnings)
  })
  it('matches the single-deposit WBTC holding return to its gain', () => {
    const vault = mockVaults.find((v) => v.name === 'WBTC')!
    expect(vault.returnPct).toBeCloseTo((vault.earned / vault.deposits) * 100)
  })
  it('compounds monthly percentages to the portfolio return', () => {
    expect(mockMonths.reduce((acc, m) => acc * (1 + m.return / 100), 1)).toBeCloseTo(1 + a.protocolReturn / 100, 10)
  })
  it('matches schematic endpoints and declared maximum drawdown', () => {
    const path = mockPath(a.protocolReturn, -a.drawdown)
    expect(path[0]).toBe(0)
    expect(path.at(-1)).toBe(a.protocolReturn)
    const result = path.reduce(
      (s, r) => {
        const peak = Math.max(s.peak, 100 + r)
        return { peak, worst: Math.min(s.worst, ((100 + r) / peak - 1) * 100) }
      },
      { peak: 100, worst: 0 }
    )
    expect(result.worst).toBeCloseTo(a.drawdown, 5)
  })
  it('merges the return journey into the brief and retains the vault performance screens', () => {
    expect(screenIdeas).toHaveLength(21)
    expect(screenIdeas.some((x) => x[0] === ('return' as string))).toBe(false)
    expect(new Set(screenIdeas.map((x) => x[0])).size).toBe(21)
    expect(screenIdeas.slice(-3).map((x) => x[0])).toEqual(['vault-detail', 'vault-compare', 'sankey'])
  })
})
