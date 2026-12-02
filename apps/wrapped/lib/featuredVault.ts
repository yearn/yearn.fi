export const featuredVaultAddress = '0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204'
// Kong humanized PPS. Keep the fixed opening and dated local development observation.
export const openingPps = 1.092651
export const checkedObservation = { date: '2026-12-01', pps: 1.127931 }
const last: typeof checkedObservation = process.env.NEXT_PUBLIC_WRAPPED_CLOSING_PPS
  ? JSON.parse(process.env.NEXT_PUBLIC_WRAPPED_CLOSING_PPS)
  : checkedObservation
const start = '2026-01-01'
const days = (Date.parse(last.date) - Date.parse(start)) / 86_400_000
const growth = last.pps / openingPps

export const featuredVault = {
  name: 'yvUSDC-1',
  url: 'https://yearn.fi/vaults/1/' + featuredVaultAddress,
  start,
  end: last.date,
  returnPct: (growth - 1) * 100,
  apyPct: (growth ** (365 / days) - 1) * 100
}
