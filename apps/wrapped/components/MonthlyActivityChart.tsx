'use client'

import { ActivityBarChart } from '@wrapped/components/ActivityBarChart'
import { formatNumber, percent } from '@wrapped/lib/experiments'
import { activityTypeStats, activityTypes, monthName, type TActivityMonth } from '@wrapped/lib/monthlyActivity'

type TChartMonth = TActivityMonth & { return: number | null; partial: boolean }
export function MonthlyActivityChart({
  months,
  end,
  periodReturn,
  showBreakdown = false
}: {
  months: TChartMonth[]
  end: string
  periodReturn: number | null
  showBreakdown?: boolean
}) {
  if (!months.length) return <p className="screen-note">No monthly activity history is available.</p>
  const total = months.reduce((sum, month) => sum + month.count, 0)
  return (
    <ActivityBarChart
      bars={months.map(({ month, count, byType, partial }) => ({
        key: month,
        label: monthName(month, 'short'),
        description: `${monthName(month, 'long')} ${month.slice(0, 4)}, ${count} indexed events${partial ? ', month to date' : ''}`,
        count,
        byType
      }))}
      label={showBreakdown ? 'Monthly indexed events by type' : 'Monthly indexed events, not unique transactions'}
      caption="Monthly activity"
      basis="Indexed events · UTC"
      showBreakdown={showBreakdown}
      details={(active) => {
        const selected = active === null ? null : months[active]
        const selectedCount = selected?.count ?? total
        const visibleMonths = selected ? [selected] : months
        const detailStats = showBreakdown
          ? activityTypeStats(visibleMonths.map((month) => month.byType))
          : [
              { label: 'Share of activity', value: total > 0 ? `${((selectedCount / total) * 100).toFixed(1)}%` : '—' },
              {
                label: selected?.partial ? 'Month-to-date return' : 'Portfolio return',
                value: percent(selected ? selected.return : periodReturn)
              }
            ]
        return {
          period: selected ? `${monthName(selected.month, 'long')} ${selected.month.slice(0, 4)}` : 'Recap total',
          coverage: !selected || selected.partial ? `Through ${end}` : 'Full calendar month',
          stats: [
            {
              label: 'Indexed events',
              color: showBreakdown ? undefined : activityTypes[0].color,
              value: formatNumber(selectedCount)
            },
            ...detailStats
          ]
        }
      }}
    />
  )
}
