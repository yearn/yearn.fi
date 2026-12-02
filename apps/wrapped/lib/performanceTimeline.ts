import type { TBalanceCoverage } from '@yearn/wrapped-contract'

export type TTimelinePoint = { date: string; value: number | null; coverage?: TBalanceCoverage }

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
  const line = coordinates
    .map(({ x, y }, i) => {
      if (y === null) return ''
      if (coordinates[i - 1]?.y != null) return `L${x},${y}`
      return `M${x},${y}${coordinates[i + 1]?.y == null ? 'h0' : ''}`
    })
    .join(' ')
  return {
    line,
    area: state.open ? `${state.area} L${state.lastX},150 L${state.startX},150 Z` : state.area,
    coordinates,
    min,
    max
  }
}
