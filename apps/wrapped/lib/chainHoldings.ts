import type { TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { summarizeSettledChainBalances, type TBalanceCoverage, type TWrapped } from '@yearn/wrapped-contract'
import { CONTRIBUTION_COLORS } from '@yearn/wrapped-contract/growth-contributions'

export function chainHoldings(payload: TWrapped) {
  const chains = payload.coverage.chains
  if (chains.length < 2) return null
  const ids = chains.map(({ id }) => id)
  const series = chains.map(({ id, name }, i) => ({
    key: String(id),
    label: name.charAt(0).toUpperCase() + name.slice(1),
    color: CONTRIBUTION_COLORS[i % CONTRIBUTION_COLORS.length]
  }))
  const daily = payload.highlights?.vaultBalances
  const snapshots = daily?.length
    ? daily.map(({ date, vaults }) => ({ date, values: summarizeSettledChainBalances(vaults, ids) }))
    : (payload.highlights?.chainBalances ?? [])
  const chart = [] as Array<{ label: string; value: number | null; coverage: TBalanceCoverage }>
  let peak = 0
  const data = snapshots.map(({ date, values }) => {
    const row: TStackedTimeline['data'][number] = { date, stackBands: {} }
    let total = 0
    let known = 0
    let complete = true
    for (const id of ids) {
      const balance = values.find(({ chainId }) => chainId === id)
      const usd = balance?.usd ?? null
      row[id] = usd
      if (usd === null || balance?.coverage === 'partial') complete = false
      if (usd === null) continue
      row.stackBands[id] = [total, total + usd]
      total += usd
      known++
    }
    peak = Math.max(peak, total)
    chart.push({
      label: date,
      value: known ? total : null,
      coverage: complete ? 'complete' : known ? 'partial' : 'unavailable'
    })
    return row
  })
  const breakdown: TStackedTimeline = { series, data, domain: [0, peak] }
  return { chart, breakdown }
}
