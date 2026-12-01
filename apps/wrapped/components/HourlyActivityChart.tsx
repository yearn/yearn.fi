'use client'

import { ActivityBarChart } from '@wrapped/components/ActivityBarChart'
import { formatNumber } from '@wrapped/lib/experiments'
import { activityTypeStats, activityTypes, formatActivityHour } from '@wrapped/lib/monthlyActivity'
import type { TLocalActivityHours } from '@yearn/wrapped-contract'

const hourRange = (hour: number): string => `${formatActivityHour(hour)}–${formatActivityHour(hour + 1)}`

export function HourlyActivityChart({
  data,
  showBreakdown = false
}: {
  data?: TLocalActivityHours
  showBreakdown?: boolean
}) {
  if (!data) return <p className="screen-note">Local activity history is unavailable.</p>
  const { counts, timeZone, byType } = data
  const total = counts.reduce((sum, count) => sum + count, 0)
  const busiestHour = counts.indexOf(Math.max(...counts))
  const zoneLabel =
    timeZone === 'UTC'
      ? 'UTC'
      : (new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortGeneric' })
          .formatToParts()
          .find((part) => part.type === 'timeZoneName')?.value ?? timeZone)
  return (
    <ActivityBarChart
      bars={counts.map((count, hour) => ({
        key: String(hour),
        label: formatActivityHour(hour),
        description: `${hourRange(hour)} local time, ${count} indexed events`,
        count,
        byType: byType?.[hour]
      }))}
      label={showBreakdown ? 'Indexed events by local hour and type' : 'Indexed events by local hour'}
      caption="Hourly activity"
      frequency="hourly"
      showBreakdown={showBreakdown}
      details={(hour) => {
        const count = hour === null ? total : counts[hour]!
        const detailStats = showBreakdown
          ? activityTypeStats(hour === null ? (byType ?? [undefined]) : [byType?.[hour]])
          : [
              { label: 'Share of activity', value: total > 0 ? `${((count / total) * 100).toFixed(1)}%` : '—' },
              { label: 'Busiest hour', value: total > 0 ? hourRange(busiestHour) : '—', context: zoneLabel }
            ]
        return {
          period: hour === null ? 'Recap total' : hourRange(hour),
          coverage: showBreakdown ? (byType ? zoneLabel : 'Activity types unavailable') : undefined,
          stats: [
            {
              label: 'Indexed events',
              color: showBreakdown ? undefined : activityTypes[0].color,
              value: formatNumber(count)
            },
            ...detailStats
          ]
        }
      }}
    />
  )
}
