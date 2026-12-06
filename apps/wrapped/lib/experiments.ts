import type { TWrapped } from '@yearn/wrapped-contract'

export const formatNumber = (value: number, digits = 1) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: digits }).format(value)
export const percent = (value: number | null) =>
  value === null ? 'Unavailable' : `${value > 0 ? '+' : ''}${formatNumber(value, 2)}%`
export const daysBetween = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1

export function explorePortfolio(payload: TWrapped) {
  const elapsed = daysBetween(payload.period.start, payload.period.end)
  const completeVaults = payload.vaults.filter((v) => v.isComplete)
  const totalDays = completeVaults.reduce((sum, v) => sum + v.heldDays, 0)
  const ranked = payload.vaults.toSorted((a, b) => b.heldDays - a.heldDays)
  const chains = payload.coverage.chains
    .map((chain) => {
      const vaults = completeVaults.filter((v) => v.chainId === chain.id)
      const days = vaults.reduce((sum, v) => sum + v.heldDays, 0)
      return { ...chain, vaults: vaults.length, days, share: totalDays ? (days / totalDays) * 100 : null }
    })
    .toSorted((a, b) => b.days - a.days)
  const points = payload.return.points.filter(
    (p) => !payload.return.baselineDate || p.date >= payload.return.baselineDate
  )
  const valid =
    payload.return.isComplete &&
    points.length > 0 &&
    points.every((p) => p.value !== null && p.value >= 0) &&
    points.every((p, i) => i === 0 || daysBetween(points[i - 1]!.date, p.date) === 2)
  const months = payload.activity.monthly.map((month) => {
    const observations = points.filter((p) => p.date.startsWith(month.month))
    const first = observations[0]
    const last = observations.at(-1)
    const previous = first ? points.findLast((p) => p.date < first.date) : undefined
    const base =
      previous?.value ??
      (first?.date === payload.return.baselineDate
        ? first.value
        : payload.return.baselineDate === '2025-12-31' && first?.date === '2026-01-01'
          ? 100
          : null)
    const monthlyReturn =
      valid && base !== null && base > 0 && last?.value != null ? (last.value / base - 1) * 100 : null
    return {
      ...month,
      return: monthlyReturn,
      end: last?.date,
      partial: month.month === payload.period.end.slice(0, 7) && payload.period.partial
    }
  })
  const drawdown = valid
    ? points.reduce(
        (state, point) => {
          const peak = Math.max(state.peak, point.value!)
          const dip = (point.value! / peak - 1) * 100
          return { peak, worst: Math.min(state.worst, dip) }
        },
        { peak: 100, worst: 0 }
      ).worst
    : null
  const activityTotal = payload.activity.monthly.reduce((sum, m) => sum + m.count, 0)
  const activeMonths = payload.activity.monthly.filter((m) => m.count > 0).length
  const busiest = payload.activity.monthly.toSorted((a, b) => b.count - a.count)[0]
  const monthlyCoverage = payload.activity.monthly.length
  return {
    elapsed,
    ranked,
    completeVaults,
    totalDays,
    chains,
    months,
    drawdown,
    averageConcurrent: payload.vaults.every((v) => v.isComplete) ? totalDays / elapsed : null,
    retained: payload.vaults.filter((v) => v.isComplete && v.stillHolding).length,
    exited: payload.vaults.filter((v) => v.isComplete && !v.stillHolding).length,
    activityTotal,
    activeMonths,
    quietMonths: monthlyCoverage - activeMonths,
    busiest,
    indexPoints: points,
    validReturn: valid,
    missingVaults: payload.vaults.length - completeVaults.length
  }
}

// Explicitly fictional scenarios exercise meaningful shapes, losses, quiet periods and missing data.
export function experimentScenario(base: TWrapped, scenario: string): TWrapped {
  if (scenario === 'original') return base
  const values = Array.from(
    { length: 320 },
    (_, i) => 100 * Math.exp(i * 0.00022 + Math.sin(i / 35) * 0.012 - Math.exp(-((i - 190) ** 2) / 500) * 0.045)
  )
  const points = values.map((value, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    value: Number(value.toFixed(6))
  }))
  const rich = {
    ...base,
    return: { ...base.return, points, pct: (points.at(-1)!.value / 100 - 1) * 100 },
    vaults: ['USDC', 'WETH', 'DAI', 'crvUSD', 'USDS', 'WBTC', 'USDC · Base', 'WETH · Base'].map((label, i) => ({
      chainId: i > 5 ? 8453 : 1,
      address: `0x${String(i + 1).repeat(40)}`,
      label,
      heldDays: [320, 290, 240, 175, 130, 80, 60, 25][i]!,
      longestStreakDays: [320, 170, 240, 90, 130, 45, 60, 25][i]!,
      stillHolding: [0, 1, 4, 6, 7].includes(i),
      isComplete: true
    })),
    activity: {
      ...base.activity,
      monthly: [6, 2, 1, 0, 8, 3, 0, 2, 11, 4, 1].map((count, i) => ({
        month: `2026-${String(i + 1).padStart(2, '0')}`,
        count
      })),
      deposits: 21,
      withdrawals: 10,
      transfers: 7
    }
  }
  if (scenario === 'quiet')
    return {
      ...rich,
      activity: {
        deposits: 0,
        withdrawals: 0,
        transfers: 0,
        hours: Array.from({ length: 24 }, () => 0),
        monthly: rich.activity.monthly.map((m) => ({ ...m, count: 0 }))
      },
      vaults: rich.vaults.slice(0, 1)
    }
  if (scenario === 'loss')
    return {
      ...rich,
      return: {
        ...rich.return,
        pct: -8,
        points: points.map((p, i) => ({
          ...p,
          value: 100 - (i / 319) * 8 + Math.sin(i / 20) * 1.5 * Math.sin((i / 319) * Math.PI)
        }))
      }
    }
  if (scenario === 'incomplete')
    return {
      ...rich,
      coverage: {
        ...rich.coverage,
        isComplete: false,
        issues: ['Fictional missing price history and one incomplete share history.']
      },
      vaults: rich.vaults.map((v, i) => ({ ...v, isComplete: i !== 0 })),
      return: { ...rich.return, pct: null, isComplete: false, points: points.map((p) => ({ ...p, value: null })) }
    }
  return rich
}
