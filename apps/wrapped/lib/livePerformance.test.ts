import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import { describe, expect, it } from 'vitest'

const address = '0x1111111111111111111111111111111111111111'
const ts = (date: string) => Date.parse(`${date}T23:59:59Z`) / 1000
const input = (status = 'ok') => ({
  address,
  summary: { isComplete: true, totalVaults: 1 },
  dataPoints: [{ timestamp: ts('2025-12-31'), growthIndex: 200 }],
  familySeries: [
    {
      chainId: 1,
      vaultAddress: address,
      symbol: 'USDC',
      status,
      dataPoints: [
        { timestamp: ts('2025-12-31'), growthIndex: 120, growthIndexContribution: 2 },
        { timestamp: ts('2026-01-01'), growthIndex: 126, growthIndexContribution: 4 },
        { timestamp: ts('2026-01-02'), growthIndex: 123, growthIndexContribution: 5 },
        { timestamp: ts('2026-01-03'), growthIndex: null, growthIndexContribution: 6 }
      ]
    }
  ]
})
describe('real vault performance windows', () => {
  it('uses the annual baseline and last held observation for exits', () => {
    const f = summarizeFamilyPerformance(input(), '2026-01-03')[0]!
    expect(f.returnPct).toBeCloseTo(2.5)
    expect(f.baselineDate).toBe('2025-12-31')
    expect(f.endDate).toBe('2026-01-02')
    expect(f.drawdown).toBeCloseTo((123 / 126 - 1) * 100)
  })
  it('normalizes annual contribution to the portfolio baseline, never calls it USD', () => {
    const family = summarizeFamilyPerformance(input(), '2026-01-03')[0]!
    expect(family.contributionPp).toBe(2)
    expect(family.contributionPoints?.map(({ value }) => value)).toEqual([0, 1, 1.5, 2])
  })
  it('keeps covered contributions available for the labeled partial chart only', () => {
    const data = input()
    Object.assign(data.summary, { isComplete: false, growthIsPartial: { index: true } })
    expect(summarizeFamilyPerformance(data, '2026-01-03')[0]!.contributionPoints).toEqual([])
    const family = summarizeFamilyPerformance(data, '2026-01-03', '2025-12-31', true)[0]!
    expect(family.contributionPp).toBeNull()
    expect(family.contributionPoints?.at(-1)?.value).toBe(2)
  })
  it('uses the recap’s in-year baseline and preserves unavailable contribution points', () => {
    const data = input()
    data.dataPoints.push({ timestamp: ts('2026-01-01'), growthIndex: 250 })
    Object.assign(data.familySeries[0]!.dataPoints[1]!, { growthIndexContribution: 4 })
    Object.assign(data.familySeries[0]!.dataPoints[2]!, { growthIndexContribution: null })
    const family = summarizeFamilyPerformance(data, '2026-01-03', '2026-01-01')[0]!
    expect(family.contributionPoints).toEqual([
      { date: '2026-01-01', value: 0 },
      { date: '2026-01-02', value: null },
      { date: '2026-01-03', value: 0.8 }
    ])
    expect(summarizeFamilyPerformance(data, '2026-01-03', null)[0]!.contributionPoints).toEqual([])
  })
  it('does not invent returns for incomplete vaults', () => {
    const f = summarizeFamilyPerformance(input('missing_pps'), '2026-01-03')[0]!
    expect(f.returnPct).toBeNull()
    expect(f.drawdown).toBeNull()
    expect(f.points).toEqual([])
  })
  it('does not take a pre-recap or future point as a closing observation', () => {
    const f = summarizeFamilyPerformance(input(), '2026-01-01')[0]!
    expect(f.returnPct).toBeCloseTo(5)
    expect(f.endDate).toBe('2026-01-01')
    expect(f.contributionPp).toBe(1)
  })
  it('starts new positions at their first observed year index and preserves a real zero', () => {
    const data = input()
    data.familySeries[0]!.dataPoints[0]!.growthIndex = null
    data.familySeries[0]!.dataPoints[1]!.growthIndex = 100
    data.familySeries[0]!.dataPoints[2]!.growthIndex = 100
    expect(summarizeFamilyPerformance(data, '2026-01-03')[0]!.returnPct).toBe(0)
  })
  it('does not infer contribution without its annual boundary', () => {
    const data = input()
    const first = data.familySeries[0]!.dataPoints[0]!
    Object.assign(first, { growthIndexContribution: null })
    expect(summarizeFamilyPerformance(data, '2026-01-03')[0]!.contributionPp).toBeNull()
  })
  it('does not substitute a stale contribution when the cutoff is missing', () => {
    expect(summarizeFamilyPerformance(input(), '2026-01-04')[0]!.contributionPp).toBeNull()
  })
})
