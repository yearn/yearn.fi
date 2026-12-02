import { portfolioGainsAt, timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { describe, expect, it } from 'vitest'

const points = Array.from({ length: 60 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
  value: 100 + i * 0.1
}))
describe('portfolio hover returns', () => {
  it('includes the validated opening baseline in January cumulative and MTD gains', () => {
    expect(portfolioGainsAt(points, 0, '2025-12-31')).toEqual({ monthly: 0, cumulative: 0 })
    const result = portfolioGainsAt(points, 15, '2025-12-31')
    expect(result.monthly).toBeCloseTo(1.5)
    expect(result.cumulative).toBeCloseTo(1.5)
  })
  it('uses previous calendar month-end for MTD and the annual baseline for cumulative', () => {
    const result = portfolioGainsAt(points, 40, '2025-12-31')
    expect(result.monthly).toBeCloseTo((104 / 103 - 1) * 100)
    expect(result.cumulative).toBeCloseTo(4)
  })
  it('never uses a later month-end observation for a hovered mid-month date', () => {
    const result = portfolioGainsAt(points, 33, '2025-12-31')
    expect(result.monthly).toBeCloseTo((103.3 / 103 - 1) * 100)
  })
  it('preserves unavailable data, including omitted days', () => {
    const missing = points.map((p, i) => ({ ...p, value: i === 35 ? null : p.value }))
    expect(portfolioGainsAt(missing, 40, '2025-12-31')).toEqual({ monthly: null, cumulative: null })
    const omitted = points.filter((_, i) => i !== 35)
    expect(portfolioGainsAt(omitted, 39, '2025-12-31')).toEqual({ monthly: null, cumulative: null })
  })
  it('allows complete MTD after an earlier gap without claiming cumulative coverage', () => {
    const missing = points.map((p, i) => ({ ...p, value: i === 10 ? null : p.value }))
    expect(portfolioGainsAt(missing, 40, '2025-12-31').monthly).not.toBeNull()
    expect(portfolioGainsAt(missing, 40, '2025-12-31').cumulative).toBeNull()
  })
  it('starts a new entrant at its validated in-year baseline', () => {
    const entered = points.slice(15).map((p, i) => ({ ...p, value: 100 + i }))
    const result = portfolioGainsAt(entered, 2, entered[0]!.date)
    expect(result.monthly).toBeCloseTo(2)
    expect(result.cumulative).toBeCloseTo(2)
  })
  it('preserves zero and negative returns', () => {
    const decline = [
      { date: '2026-01-01', value: 100 },
      { date: '2026-01-02', value: 99 }
    ]
    expect(portfolioGainsAt(decline, 0, '2025-12-31').monthly).toBe(0)
    expect(portfolioGainsAt(decline, 1, '2025-12-31').cumulative).toBeCloseTo(-1)
  })
})
describe('gradient area geometry', () => {
  it('closes separate areas without bridging missing observations', () => {
    const chart = timelineGeometry([
      { date: 'a', value: 100 },
      { date: 'b', value: 101 },
      { date: 'c', value: null },
      { date: 'd', value: 102 },
      { date: 'e', value: 103 }
    ])
    expect(chart.line.match(/M/g)).toHaveLength(2)
    expect(chart.area.match(/Z/g)).toHaveLength(2)
    expect(chart.coordinates[2]!.y).toBeNull()
    expect(chart.area).not.toContain('NaN')
  })
  it('handles flat zero values', () => {
    const chart = timelineGeometry([
      { date: 'a', value: 0 },
      { date: 'b', value: 0 }
    ])
    expect(chart.line).not.toContain('NaN')
    expect(chart.min).toBe(0)
    expect(chart.max).toBe(0)
  })
  it('connects partial and complete balances with one solid line and leaves unavailable days open', () => {
    const chart = timelineGeometry([
      { date: 'a', value: 1, coverage: 'partial' },
      { date: 'b', value: 1.5, coverage: 'partial' },
      { date: 'c', value: 2, coverage: 'complete' },
      { date: 'd', value: 2.5, coverage: 'complete' },
      { date: 'e', value: null, coverage: 'unavailable' },
      { date: 'f', value: 3, coverage: 'partial' }
    ])
    expect(chart.line.match(/M/g)).toHaveLength(2)
    expect(chart.line).toMatch(/M585,20h0$/)
    expect(chart.line.match(/L/g)).toHaveLength(3)
    expect(chart.area.match(/Z/g)).toHaveLength(2)
  })
})
