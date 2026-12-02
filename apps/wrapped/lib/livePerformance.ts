import { performanceHistoryInput, type TLivePerformance } from '@yearn/wrapped-contract'

const iso = (timestamp: number) => new Date(timestamp * 1000).toISOString().slice(0, 10)
export function summarizeFamilyPerformance(
  input: unknown,
  end: string,
  baselineDate: string | null = '2025-12-31',
  includePartialIndex = false
): TLivePerformance['families'] {
  const history = performanceHistoryInput.parse(input)
  const indexIsPartial = history.summary.growthIsPartial?.index === true
  const indexIsComplete = history.summary.isComplete && !indexIsPartial
  const portfolioBase = history.dataPoints.findLast((p) => iso(p.timestamp) === baselineDate)?.growthIndex
  return history.familySeries.map((f) => {
    const records = f.dataPoints
      .map((p) => ({ ...p, date: iso(p.timestamp) }))
      .filter((p) => p.date <= end)
      .toSorted((a, b) => a.timestamp - b.timestamp)
    const annual = records.filter((p) => p.date >= '2026-01-01')
    const opening = records.find((p) => p.date === '2025-12-31')
    const first = opening?.growthIndex != null ? { ...opening } : annual.find((p) => p.growthIndex !== null)
    const last = annual.findLast((p) => p.growthIndex !== null)
    const complete =
      f.status === 'ok' && first?.growthIndex != null && first.growthIndex > 0 && last?.growthIndex != null
    const points = complete
      ? annual
          .filter((p) => p.date >= first!.date && p.date <= last!.date)
          .map((p) => ({
            date: p.date,
            value: p.growthIndex === null ? null : (p.growthIndex / first!.growthIndex!) * 100
          }))
      : []
    const normalized = points.flatMap((p) => (p.value === null ? [] : [p.value]))
    const drawdown = complete
      ? normalized.reduce(
          (s, v) => {
            const peak = Math.max(s.peak, v)
            return { peak, worst: Math.min(s.worst, (v / peak - 1) * 100) }
          },
          { peak: 100, worst: 0 }
        ).worst
      : null
    const contributionBase = records.findLast((p) => p.date === baselineDate)?.growthIndexContribution
    const contributionPoints =
      f.status === 'ok' &&
      (indexIsComplete || (includePartialIndex && indexIsPartial)) &&
      portfolioBase != null &&
      portfolioBase > 0 &&
      contributionBase != null
        ? records
            .filter((point) => baselineDate !== null && point.date >= baselineDate)
            .map(({ date, growthIndexContribution }) => ({
              date,
              value:
                growthIndexContribution == null
                  ? null
                  : ((growthIndexContribution - contributionBase) / portfolioBase) * 100
            }))
        : []
    return {
      chainId: f.chainId,
      address: f.vaultAddress.toLowerCase(),
      label: f.symbol ?? f.vaultAddress.slice(0, 8),
      returnPct: complete ? (last!.growthIndex! / first!.growthIndex! - 1) * 100 : null,
      drawdown,
      contributionPp: indexIsComplete
        ? (contributionPoints.findLast((point) => point.date === end)?.value ?? null)
        : null,
      contributionPoints,
      baselineDate: complete ? first!.date : null,
      endDate: complete ? last!.date : null,
      points
    }
  })
}
