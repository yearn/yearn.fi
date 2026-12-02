import type { THistoryCache } from '@yearn/wrapped-contract'

export type TMeasurement = { start: number; end: number; ok: boolean; cache: THistoryCache }
export function summarize(rows: TMeasurement[]) {
  const successful = rows.filter((row) => row.ok)
  const durations = successful.map((row) => row.end - row.start).sort((a, b) => a - b)
  let peak = 0,
    active = 0
  const edges = rows
    .flatMap(
      (row) =>
        [
          [row.start, 1],
          [row.end, -1]
        ] as const
    )
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  for (const [, delta] of edges) {
    active += delta
    peak = Math.max(peak, active)
  }
  return {
    requests: rows.length,
    errors: rows.length - successful.length,
    errorRate: rows.length ? (rows.length - successful.length) / rows.length : null,
    peakInFlight: peak,
    p95Ms: durations[Math.ceil(durations.length * 0.95) - 1] ?? null,
    under3s: rows.length ? durations.filter((ms) => ms < 3000).length / rows.length : null
  }
}

export function recapMetrics(rows: TMeasurement[], coldLimit: number, coldErrorBudget: number) {
  const group = (state: THistoryCache) => summarize(rows.filter((row) => row.cache === state))
  const cached = group('hit'),
    uncached = group('miss'),
    shared = group('shared'),
    unknown = group('unknown')
  const pass =
    cached.under3s !== null &&
    cached.under3s >= 0.95 &&
    uncached.errorRate !== null &&
    uncached.errorRate <= coldErrorBudget &&
    uncached.peakInFlight <= coldLimit &&
    shared.errors === 0 &&
    unknown.requests === 0
  return { cached, uncached, shared, unknown, pass }
}
