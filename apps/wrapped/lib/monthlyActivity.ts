import type { TActivityCounts } from '@yearn/wrapped-contract'

export const activityTypes = [
  { key: 'deposits', label: 'Deposits', color: '#2f7dff' },
  { key: 'withdrawals', label: 'Withdrawals', color: '#e06672' },
  { key: 'transfers', label: 'Share transfers', color: '#8b6ddd' },
  { key: 'stakes', label: 'Stakes', color: '#159787' },
  { key: 'unstakes', label: 'Unstakes', color: '#d78a35' }
] as const satisfies ReadonlyArray<{ key: keyof TActivityCounts; label: string; color: string }>

const fullMonth = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
const shortMonth = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })

export const monthName = (month: string, style: 'short' | 'long'): string =>
  (style === 'short' ? shortMonth : fullMonth).format(new Date(`${month}-01T00:00:00Z`))

export const formatActivityHour = (hour: number): string => `${String(hour % 24).padStart(2, '0')}:00`
