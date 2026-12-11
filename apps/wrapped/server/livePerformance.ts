import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import {
  parseLivePerformance,
  performanceBalanceInput,
  performanceBreakdownInput,
  type TLivePerformance,
  type TWrapped
} from '@yearn/wrapped-contract'

export async function loadLivePerformance(
  recap: TWrapped,
  signal: AbortSignal,
  { requireAvailable = false }: { requireAvailable?: boolean } = {}
): Promise<TLivePerformance> {
  const address = recap.address.toLowerCase()
  if (requireAvailable && !recap.vaults.length && !recap.firstActivity && recap.highlights?.governance) {
    return parseLivePerformance({
      address,
      generatedAt: recap.generatedAt,
      end: recap.period.end,
      issues: [],
      snapshots: [],
      balance: [],
      families: []
    })
  }
  const base = process.env.YEARN_HOLDINGS_URL ?? 'https://yearn.fi'
  const load = async (path: string, extra: Record<string, string> = {}) => {
    const url = new URL(`/api/holdings/${path}`, base)
    url.searchParams.set('address', address)
    Object.entries(extra).forEach(([key, value]) => {
      url.searchParams.set(key, value)
    })
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)])
    })
    if (!response.ok) throw Error('Source unavailable')
    const json = await response.json()
    if (json.address?.toLowerCase() !== address) throw Error('Address mismatch')
    return json
  }
  const dates = ['2025-12-31', '2026-06-30', recap.period.end].filter(
    (d, i, list) => d <= recap.period.end && list.indexOf(d) === i
  )
  const tasks = [
    load('protocol-return/history', { timeframe: 'all' }),
    load('history', { timeframe: 'all', coverage: '1' }),
    ...dates.map((date) => load('breakdown', { date }))
  ]
  const responses = await Promise.allSettled(tasks)
  const issues: string[] = []
  const read = <T>(i: number, name: string, parse: (input: unknown) => T): T | null => {
    const response = responses[i]
    if (response?.status === 'fulfilled') {
      try {
        return parse(response.value)
      } catch {
        issues.push(`${name}: source response could not be verified.`)
        return null
      }
    }
    issues.push(`${name}: source temporarily unavailable.`)
    return null
  }
  const liveFamilies = read(0, 'Vault performance', (v) =>
    summarizeFamilyPerformance(v, recap.period.end, recap.return.baselineDate, Boolean(recap.return.partial))
  )
  const families = liveFamilies ?? []
  const balanceInput = read(1, 'Balance history', (v) => performanceBalanceInput.parse(v))
  const balance =
    balanceInput?.dataPoints
      .filter((p) => p.date >= '2026-01-01' && p.date <= recap.period.end)
      .map(({ date, value, coverage }) => ({ date, value: coverage === 'unavailable' ? null : value, coverage })) ?? []
  if (balance.some(({ coverage, value }) => coverage !== 'complete' || value === null))
    issues.push('On some dates, balances include only positions with available valuations.')
  const snapshots = dates.flatMap((date, i) => {
    const result = read(i + 2, `Snapshot ${date}`, (v) => performanceBreakdownInput.parse(v))
    if (!result || result.date !== date) {
      if (result) issues.push(`Snapshot ${date}: returned date did not match.`)
      return []
    }
    const complete =
      result.summary.missingMetadata === 0 &&
      result.summary.missingPps === 0 &&
      result.summary.missingPrice === 0 &&
      !result.summary.hasIncompleteShares &&
      result.vaults.every((v) => v.status === 'ok' && v.usdValue !== null)
    if (!complete) issues.push(`Snapshot ${date} has incomplete valuation coverage.`)
    return [
      {
        date,
        complete,
        totalUsd: complete ? result.summary.totalUsdValue : null,
        vaults: result.vaults.map((v) => ({
          chainId: v.chainId,
          address: v.vaultAddress.toLowerCase(),
          label: v.metadata?.symbol ?? v.vaultAddress.slice(0, 8),
          usd: v.status === 'ok' ? v.usdValue : null
        }))
      }
    ]
  })
  if (requireAvailable && liveFamilies === null && balanceInput === null && !snapshots.length) {
    throw Error('Live performance sources are unavailable')
  }
  if (families.length < recap.vaults.length)
    issues.push(
      `Compact performance response includes ${families.length} of ${recap.vaults.length} recap vaults; rankings cover returned families only.`
    )
  const payload: TLivePerformance = {
    address,
    generatedAt: new Date().toISOString(),
    end: recap.period.end,
    issues,
    snapshots,
    balance,
    families
  }
  return parseLivePerformance(payload)
}
