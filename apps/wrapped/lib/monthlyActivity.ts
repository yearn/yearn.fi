import { formatNumber } from '@wrapped/lib/experiments'
import type { TActivityCounts, TWrapped } from '@yearn/wrapped-contract'

export type TActivityMonth = TWrapped['activity']['monthly'][number]
export type TActivityBreakdownBar = { label: string; count: number; byType?: TActivityCounts }

export const activityTypes = [
  { key: 'deposits', label: 'Deposits', color: 'var(--color-primary)' },
  { key: 'withdrawals', label: 'Withdrawals', color: '#e06672' },
  { key: 'transfers', label: 'Share transfers', color: '#8b6ddd' },
  { key: 'stakes', label: 'Stakes', color: '#159787' },
  { key: 'unstakes', label: 'Unstakes', color: '#d78a35' }
] as const satisfies ReadonlyArray<{ key: keyof TActivityCounts; label: string; color: string }>

export function activityTypeStats(buckets: Array<TActivityCounts | undefined>) {
  const available = buckets.every((bucket) => bucket !== undefined)
  return activityTypes.map(({ key, label, color }) => ({
    label,
    color,
    value: available ? formatNumber(buckets.reduce((sum, bucket) => sum + bucket![key], 0)) : '—',
    unavailable: !available
  }))
}

const fullMonth = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
const shortMonth = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })

export const monthName = (month: string, style: 'short' | 'long'): string =>
  (style === 'short' ? shortMonth : fullMonth).format(new Date(`${month}-01T00:00:00Z`))

export const formatActivityHour = (hour: number): string => `${String(hour % 24).padStart(2, '0')}:00`
export const activityAxisMax = (bars: Array<{ count: number }>): number =>
  Math.max(2, Math.ceil(Math.max(0, ...bars.map((bar) => bar.count)) / 10) * 10)
