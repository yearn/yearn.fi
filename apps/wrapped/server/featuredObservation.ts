import { checkedObservation, featuredVaultAddress } from '../lib/featuredVault'

export async function closingObservation(now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const timestamp = Math.min(today / 1000 - 86400, Date.UTC(2026, 11, 31) / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  try {
    const response = await fetch('https://kong.yearn.fi/api/rest/timeseries/pps/1/' + featuredVaultAddress, {
      signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) throw new Error('Kong returned ' + response.status)
    const rows: unknown = await response.json()
    const row = Array.isArray(rows) && rows.find((row) => row?.time === timestamp && row.component === 'humanized')
    const pps = Number(row?.value)
    if (!Number.isFinite(pps) || pps <= 0) throw new Error('Missing humanized closing PPS for ' + date)
    return { date, pps }
  } catch (error) {
    if (checkedObservation.date === date) return checkedObservation
    throw error
  }
}
