import { experimentScenario, explorePortfolio } from '@wrapped/lib/experiments'
import { demo } from '@wrapped/test/fixtures/recap'
import { parseWrapped } from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

describe('portfolio experiments', () => {
  it('measures overlapping holding time without calling it dollar allocation', () => {
    const data = explorePortfolio(demo)
    expect(data.elapsed).toBe(320)
    expect(data.totalDays).toBe(590)
    expect(data.averageConcurrent).toBeCloseTo(590 / 320)
    expect(data.chains.reduce((sum, c) => sum + c.share!, 0)).toBeCloseTo(100)
    expect(data.retained).toBe(2)
  })
  it('compounds monthly returns back to the annual index', () => {
    const data = explorePortfolio(demo)
    expect(data.months.reduce((product, m) => product * (1 + m.return! / 100), 1)).toBeCloseTo(1.0742)
    expect(data.drawdown).toBe(0)
  })
  it('does not rank incomplete histories into aggregate averages or invent missing returns', () => {
    const data = explorePortfolio(experimentScenario(demo, 'incomplete'))
    expect(data.averageConcurrent).toBeNull()
    expect(data.missingVaults).toBe(1)
    expect(data.drawdown).toBeNull()
    expect(data.months.every((m) => m.return === null)).toBe(true)
  })
  it('rejects gaps rather than bridging them into a monthly return', () => {
    const data = explorePortfolio({
      ...demo,
      return: { ...demo.return, points: demo.return.points.filter((_, i) => i !== 60) }
    })
    expect(data.validReturn).toBe(false)
    expect(data.months.every((m) => m.return === null)).toBe(true)
  })
  it('distinguishes a quiet holder from an empty portfolio and preserves losses', () => {
    const quiet = explorePortfolio(experimentScenario(demo, 'quiet'))
    expect(quiet.activityTotal).toBe(0)
    expect(quiet.totalDays).toBe(320)
    const loss = explorePortfolio(experimentScenario(demo, 'loss'))
    expect(loss.drawdown).toBeLessThan(0)
    expect(loss.months.some((m) => m.return! < 0)).toBe(true)
  })
  it('keeps all fictional scenarios contract-valid', () => {
    const scenarios = ['explorer', 'quiet', 'loss', 'incomplete', 'original']
    scenarios.forEach((s) => {
      expect(parseWrapped(experimentScenario(demo, s))).toBeTruthy()
    })
  })
  it('accepts pre-entry nulls without treating them as missing pricing', () => {
    const payload = {
      ...demo,
      return: {
        ...demo.return,
        baselineDate: '2026-03-01',
        points: demo.return.points.map((p) => ({ ...p, value: p.date < '2026-03-01' ? null : p.value }))
      }
    }
    const result = explorePortfolio(payload)
    expect(result.validReturn).toBe(true)
    expect(result.months[0]!.return).toBeNull()
    expect(result.months[2]!.return).not.toBeNull()
    expect(result.indexPoints[0]!.date).toBe('2026-03-01')
  })
  it('handles empty portfolios without infinities', () => {
    const data = explorePortfolio({ ...demo, vaults: [], activity: { ...demo.activity, monthly: [] } })
    expect(data.averageConcurrent).toBe(0)
    expect(data.chains.every((c) => c.share === null)).toBe(true)
    expect(data.activityTotal).toBe(0)
  })
})
