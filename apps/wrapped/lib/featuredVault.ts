// Humanized PPS observations from Kong's Ethereum yvUSDC-1 series.
// https://kong.yearn.fi/api/rest/timeseries/pps/1/0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204
const first = { date: '2026-01-01', pps: 1.092651 }
const last = { date: '2026-12-02', pps: 1.12805 }
const growth = last.pps / first.pps
const days = (Date.parse(last.date) - Date.parse(first.date)) / 86_400_000

export const featuredVault = {
  name: 'yvUSDC-1',
  url: 'https://yearn.fi/vaults/1/0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204',
  start: first.date,
  end: last.date,
  returnPct: (growth - 1) * 100,
  apyPct: (growth ** (365 / days) - 1) * 100
}
