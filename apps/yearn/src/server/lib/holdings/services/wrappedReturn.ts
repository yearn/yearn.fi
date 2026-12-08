import type { TWrapped } from '@yearn/wrapped-contract'

const START = Date.UTC(2026, 0, 1) / 1000

export function buildWrappedReturn(
  history: {
    dataPoints: { date: string; timestamp: number; growthIndex: number | null }[]
    summary: { isComplete: boolean; growthIsPartial?: { index: boolean } }
  },
  end: number,
  hasOpeningPosition = true
): TWrapped['return'] {
  const points = history.dataPoints.filter((point) => point.timestamp <= end)
  const baseline = points.findLast((point) => point.date === '2025-12-31')
  const yearPoints = points.filter((point) => point.timestamp >= START)
  // A wallet entering during the year has no exposed capital before its first index.
  // Use that first observation only if the pre-year index is null (no exposure).
  const base =
    baseline?.growthIndex != null
      ? baseline
      : !hasOpeningPosition && baseline?.growthIndex === null
        ? yearPoints.find((point) => point.growthIndex !== null)
        : undefined
  const last = yearPoints.at(-1)
  const hasSeries =
    baseline !== undefined &&
    yearPoints.length > 0 &&
    yearPoints.length === Math.floor((end - START + 1) / 86400) &&
    base?.growthIndex != null &&
    base.growthIndex > 0 &&
    last?.growthIndex != null &&
    yearPoints.filter((point) => point.timestamp >= base.timestamp).every((point) => point.growthIndex !== null)
  const indexIsPartial = history.summary.growthIsPartial?.index === true
  const complete = hasSeries && history.summary.isComplete && !indexIsPartial
  const indexPct = hasSeries ? (last.growthIndex! / base.growthIndex! - 1) * 100 : null
  const normalize = (includeValues: boolean) =>
    yearPoints.map((point) => ({
      date: point.date,
      value: includeValues && point.growthIndex !== null ? (point.growthIndex / base!.growthIndex!) * 100 : null
    }))
  return {
    pct: complete ? indexPct : null,
    baselineDate: base?.date ?? null,
    isComplete: Boolean(complete),
    points: normalize(complete),
    ...(indexIsPartial && indexPct !== null ? { partial: { pct: indexPct, points: normalize(true) } } : {})
  }
}
