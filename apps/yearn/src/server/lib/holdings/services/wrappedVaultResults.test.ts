import { describe, expect, it } from 'vitest'
import type { TPositionTimelineIndex } from '@/server/lib/holdings/services/holdings'
import { heldPpsPerformance } from '@/server/lib/holdings/services/wrappedVaultResults'

const start = Date.UTC(2026, 0, 1) / 1_000
const day = 86_400
const sampleTimes = Array.from({ length: 7 }, (_, offset) => start - 1 + offset * day)
const vault = {
  chainId: 1,
  address: '0x1111111111111111111111111111111111111111',
  label: 'USDC',
  isComplete: true,
  heldDays: 4,
  longestStreakDays: 2,
  stillHolding: true
}
const index: TPositionTimelineIndex = new Map([
  [`1:${vault.address}`, { timestamps: [start - day, sampleTimes[2]!, sampleTimes[5]!], balances: [10n, 0n, 10n] }]
])
const prices = new Map(sampleTimes.map((time, index) => [time, [2, 2.1, 2.2, 5, 7, 8, 8.8][index]!]))

describe('Wrapped vault PPS', () => {
  it('compounds held intervals and leaves gaps when the position was closed', () => {
    const performance = heldPpsPerformance(vault, index, sampleTimes, (time) => prices.get(time) ?? null)
    expect(performance?.pct).toBeCloseTo(21)
    expect(performance?.points.slice(3, 5).map(({ value }) => value)).toEqual([null, null])
    expect(performance?.points[0]?.value).toBe(100)
  })

  it('requires a PPS observation at the start of the holding period', () => {
    expect(
      heldPpsPerformance(vault, index, sampleTimes, (time) =>
        time === sampleTimes[0] ? null : (prices.get(time) ?? null)
      )
    ).toBeNull()
  })
})
