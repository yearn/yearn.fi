import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TWrapped } from '@yearn/wrapped-contract'

type TVault = { chainId: number; address: string }
const keyOf = ({ chainId, address }: TVault) => `${chainId}:${address.toLowerCase()}`
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function datesLabel(dates: Set<string>) {
  const ranges: { from: string; to: string }[] = []
  Array.from(dates)
    .sort()
    .forEach((date) => {
      const last = ranges.at(-1)
      if (last && Date.parse(date) - Date.parse(last.to) === 86_400_000) last.to = date
      else ranges.push({ from: date, to: date })
    })
  return ranges.map(({ from, to }) => shortDate.formatRange(new Date(from), new Date(to))).join(', ')
}

export function storyCoverage(payload: TWrapped, data?: TStoryVaultData) {
  const impacts = new Map<string, Map<string, Set<string>>>()
  const identities = new Map(data?.identities.map((v) => [keyOf(v), v.name]))
  const labels = new Map(payload.vaults.map((v) => [keyOf(v), v.label]))
  const add = (vault: TVault, effect: string, date?: string) => {
    const key = keyOf(vault)
    const effects = impacts.get(key) ?? new Map<string, Set<string>>()
    const dates = effects.get(effect) ?? new Set<string>()
    if (date) dates.add(date)
    effects.set(effect, dates)
    impacts.set(key, effects)
  }
  const highlights = payload.highlights
  const chainSnapshots = new Set(
    highlights?.chainBalances.flatMap(({ date, values }) => values.map(({ chainId }) => `${date}:${chainId}`))
  )
  const balances = highlights?.vaultBalances ?? data?.performance.snapshots ?? []
  balances.forEach(({ date, vaults }) => {
    vaults.forEach((vault) => {
      if (vault.usd !== null) return
      add(vault, 'The portfolio balance is missing this vault’s dollar value', date)
      if (chainSnapshots.has(`${date}:${vault.chainId}`))
        add(vault, 'The balance for this chain is also missing this vault’s value', date)
    })
  })
  const results = highlights?.vaultResults
  results?.pps.excluded?.forEach((v) => {
    add(
      v,
      'We couldn’t measure price per share growth for this vault, so it’s left out of the best-performing vault comparison.'
    )
  })
  results?.earnings.excluded?.forEach((v) => {
    add(
      v,
      'We couldn’t calculate full-period dollar earnings for this vault. The annual total and highest-earning vault comparison exclude it.'
    )
  })
  const history = results?.earnings.history
  const earnings = new Map(history?.vaults.map((v) => [keyOf(v), v]))
  const families = new Map(data?.performance.families.map((v) => [keyOf(v), v]))
  payload.vaults.forEach((vault) => {
    if (!vault.isComplete) add(vault, 'We have gaps in the record of when you held this vault.')
    const family = families.get(keyOf(vault))
    if (data && family?.returnPct == null)
      add(vault, 'We couldn’t calculate the return for the time you held this vault.')
    if (data && (payload.return.partial || payload.return.isComplete) && !family?.contributionPoints?.length)
      add(vault, 'The return breakdown can’t show how much this vault contributed.')
    if (!history) return
    const series = earnings.get(keyOf(vault))
    history.dates.forEach((date, i) => {
      if (date >= payload.period.start && series?.values[i] == null)
        add(vault, 'The earnings total is missing this vault’s earnings', date)
    })
  })
  const notes = [...payload.coverage.issues]
  if (results && results.pps.covered < results.vaultCount)
    notes.push(
      `Best-performing vault compares ${results.pps.covered} of ${results.vaultCount} vaults with a measured price-per-share return.`
    )
  if (results && results.earnings.covered < results.vaultCount)
    notes.push(
      `Annual earnings and the highest-earning vault include ${results.earnings.covered} of ${results.vaultCount} vaults.`
    )
  if (!highlights?.vaultBalances && data)
    notes.push(...data.performance.issues.filter((issue) => /balance|snapshot/i.test(issue)))
  const rows = Array.from(impacts, ([key, effects]) => {
    const [chainId, address] = key.split(':')
    const name = identities.get(key) ?? labels.get(key) ?? address
    const chain = payload.coverage.chains.find((c) => String(c.id) === chainId)?.name ?? `Chain ${chainId}`
    return {
      key,
      name,
      chain: chain.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()),
      href: `https://yearn.fi/vaults/${chainId}/${address}`,
      effects: Array.from(effects, ([label, dates]) => (dates.size ? `${label} on ${datesLabel(dates)}.` : label))
    }
  })
  return { rows, notes }
}
