import type { TBalanceCoverage } from '@yearn/wrapped-contract'

export type TTimelinePoint = { date: string; value: number | null; coverage?: TBalanceCoverage }
const day = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000

export function timelineGeometry(points: TTimelinePoint[], domain?: [number, number]) {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  const [min, max] = domain ?? [Math.min(...values), Math.max(...values)]
  const spread = max - min || 1
  const coordinates = points.map((p, i) => ({
    x: 15 + (i / Math.max(1, points.length - 1)) * 570,
    y: p.value === null ? null : 150 - ((p.value - min) / spread) * 130
  }))
  const state = coordinates.reduce(
    (s, p) => {
      if (p.y === null)
        return {
          area: s.open ? `${s.area} L${s.lastX},150 L${s.startX},150 Z` : s.area,
          open: false,
          startX: s.startX,
          lastX: s.lastX
        }
      return {
        area: `${s.area} ${s.open ? 'L' : 'M'}${p.x},${p.y}`,
        open: true,
        startX: s.open ? s.startX : p.x,
        lastX: p.x
      }
    },
    { area: '', open: false, startX: 0, lastX: 0 }
  )
  const paths = coordinates.reduce<{ line: string; partialLine: string; last: 'line' | 'partialLine' | null }>(
    (paths, { x, y }, index) => {
      if (y === null) {
        paths.last = null
        return paths
      }
      const previous = coordinates[index - 1]
      const kind =
        points[index]?.coverage === 'partial' || (previous?.y != null && points[index - 1]?.coverage === 'partial')
          ? 'partialLine'
          : 'line'
      if (previous?.y == null) {
        if (coordinates[index + 1]?.y == null) paths[kind] += ` M${x},${y}h0`
        return paths
      }
      const move = paths.last === kind ? '' : ` M${previous.x},${previous.y}`
      paths[kind] += `${move} L${x},${y}`
      paths.last = kind
      return paths
    },
    { line: '', partialLine: '', last: null }
  )
  return {
    line: paths.line,
    partialLine: paths.partialLine,
    area: state.open ? `${state.area} L${state.lastX},150 L${state.startX},150 Z` : state.area,
    coordinates,
    min,
    max
  }
}

export function portfolioGainsAt(points: TTimelinePoint[], index: number, baselineDate: string | null) {
  const current = points[index]
  if (!current || current.value === null || !baselineDate || current.date < baselineDate)
    return { monthly: null, cumulative: null }
  const date = new Date(`${current.date}T00:00:00Z`)

  const previousMonthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0)).toISOString().slice(0, 10)
  const isFirstMonth = baselineDate >= previousMonthEnd && baselineDate <= current.date
  const anchorDate = isFirstMonth ? baselineDate : previousMonthEnd
  const anchorValue = isFirstMonth ? 100 : points.find((p) => p.date === previousMonthEnd)?.value
  const interval = points.filter((p) => p.date > anchorDate && p.date <= current.date)
  const complete =
    interval.length === day(current.date) - day(anchorDate) &&
    interval.every((p, i) => p.value !== null && day(p.date) === day(anchorDate) + i + 1)
  const monthly = complete && anchorValue != null && anchorValue > 0 ? (current.value / anchorValue - 1) * 100 : null
  const exposed = points.filter((p) => p.date >= baselineDate && p.date <= current.date)
  // The virtual Dec 31 baseline is 100; in-year baselines are actual first-exposure points.
  const cumulativeComplete =
    baselineDate === '2025-12-31'
      ? exposed.length === day(current.date) - day(baselineDate) &&
        exposed.every((p, i) => p.value !== null && day(p.date) === day(baselineDate) + i + 1)
      : exposed.length === day(current.date) - day(baselineDate) + 1 &&
        exposed.every((p, i) => p.value !== null && day(p.date) === day(baselineDate) + i)
  return { monthly, cumulative: cumulativeComplete ? (current.value / 100 - 1) * 100 : null }
}
