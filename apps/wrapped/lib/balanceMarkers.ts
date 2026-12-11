import type { TWrapped } from '@yearn/wrapped-contract'
import { activityTypes } from './monthlyActivity'

export const flowTypes = [
  activityTypes[0],
  activityTypes[1],
  { key: 'swaps', label: 'Swaps', color: '#9469cb' },
  { key: 'transfersIn', label: 'Transfers in', color: '#159787' },
  { key: 'transfersOut', label: 'Transfers out', color: '#cd8438' }
] as const

// The timeline spaces observations evenly. Place intervening events proportionally
// between the same two observations, including on charts with sparse snapshots.
export function balanceMarkers(points: { date: string }[], days: TWrapped['activity']['portfolioFlowDays']) {
  return (days ?? [])
    .flatMap((day) => {
      const next = points.findIndex(({ date }) => date >= day.date)
      if (next < 0 || !points.length || day.date < points[0]!.date) return []
      const exact = points[next]!.date === day.date
      const previous = exact ? next : next - 1
      const start = Date.parse(points[previous]!.date)
      const index = exact ? next : previous + (Date.parse(day.date) - start) / (Date.parse(points[next]!.date) - start)
      return [
        {
          ...day,
          types: flowTypes.filter(({ key }) => day[key] > 0),
          fraction: index / Math.max(1, points.length - 1),
          pointIndex: exact ? next : null
        }
      ]
    })
    .sort((a, b) => a.fraction - b.fraction)
}
