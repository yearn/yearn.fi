import { timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { describe, expect, it } from 'vitest'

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
