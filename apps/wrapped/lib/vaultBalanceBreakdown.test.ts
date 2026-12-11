import { buildVaultBalanceBreakdown, vaultsByClosingBalance } from '@wrapped/lib/vaultBalanceBreakdown'
import { demo } from '@wrapped/test/fixtures/recap'
import { getPortfolioGrowthVaultKey } from '@yearn/wrapped-contract/growth-contributions'
import { describe, expect, it } from 'vitest'

describe('vault balance breakdown', () => {
  it('ranks the legend by closing balance and places unavailable balances after zero', () => {
    const vaults = Array.from({ length: 4 }, (_, index) => ({
      chainId: 1,
      address: `0x${String(index + 1).padStart(40, '0')}`
    }))
    const { breakdown } = buildVaultBalanceBreakdown(
      [
        { date: '2026-01-01', vaults: vaults.map((vault, index) => ({ ...vault, usd: 1000 - index })) },
        { date: '2026-11-30', vaults: vaults.map((vault, index) => ({ ...vault, usd: [0, 7, null, 500][index]! })) }
      ],
      []
    )!
    const closing = breakdown!.data.at(-1)!
    expect(vaultsByClosingBalance(breakdown!).map(({ key }) => closing[key])).toEqual([500, 7, 0, null])
    expect(breakdown!.series.map(({ key }) => closing[key])).toEqual([0, 7, null, 500])
  })

  it('retains a closed vault, preserves unknown values, and reconciles each visible stack with the balance', () => {
    const [first, second] = demo.vaults
    const firstKey = getPortfolioGrowthVaultKey(first!.chainId, first!.address)
    const secondKey = getPortfolioGrowthVaultKey(second!.chainId, second!.address)
    const history = [
      {
        date: '2026-01-01',
        vaults: [
          { ...first!, usd: 500 },
          { ...second!, usd: null }
        ]
      },
      { date: '2026-01-02', vaults: [{ ...second!, usd: null }] },
      { date: '2026-01-03', vaults: [{ ...second!, usd: 200 }] },
      { date: '2026-01-04', vaults: [] }
    ]
    const { balance, breakdown } = buildVaultBalanceBreakdown(history, demo.vaults)!
    expect(balance.map(({ value, coverage }) => [value, coverage])).toEqual([
      [500, 'partial'],
      [null, 'unavailable'],
      [200, 'complete'],
      [0, 'complete']
    ])
    expect(breakdown?.series.map(({ key }) => key)).toEqual([firstKey, secondKey])
    expect(breakdown?.data.map((day) => [day[firstKey], day[secondKey]])).toEqual([
      [500, null],
      [0, null],
      [0, 200],
      [0, 0]
    ])
    expect(breakdown?.data[1]?.stackBands).toEqual({})
    expect(breakdown?.data[2]?.stackBands[secondKey]).toEqual([0, 200])
  })

  it('keeps the known smaller positions in Other and marks a partial closing subtotal', () => {
    const vaults = Array.from({ length: 11 }, (_, index) => ({
      chainId: 1,
      address: `0x${String(index).padStart(40, '0')}`,
      usd: 100 - index
    }))
    const { balance, breakdown } = buildVaultBalanceBreakdown(
      [
        { date: '2026-01-01', vaults },
        { date: '2026-01-02', vaults: [...vaults.slice(0, 9), { ...vaults[9]!, usd: null }] }
      ],
      []
    )!
    const last = breakdown!.data.at(-1)!
    expect(breakdown?.series.at(-1)).toMatchObject({ label: 'Other vaults', partialAtClose: true })
    expect(last.other).toBe(92)
    expect(last.stackBands.other?.[1]).toBe(balance.at(-1)?.value)
  })
})
