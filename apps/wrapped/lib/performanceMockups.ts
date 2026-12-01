// Illustrative accounting only. These values never enter the live Wrapped API.
export const mockVaults = [
  {
    name: 'USDC',
    chain: 'Ethereum',
    opening: 60000,
    deposits: 0,
    withdrawals: 3200,
    earned: 3200,
    closing: 60000,
    returnPct: 5.6,
    benchmark: 0,
    drawdown: -0.1,
    days: 320,
    yield: 3200,
    price: 0
  },
  {
    name: 'WETH',
    chain: 'Ethereum',
    opening: 25000,
    deposits: 4000,
    withdrawals: 1200,
    earned: 2200,
    closing: 30000,
    returnPct: 8.9,
    benchmark: 6.1,
    drawdown: -9.8,
    days: 280,
    yield: 700,
    price: 1500
  },
  {
    name: 'USDS',
    chain: 'Base',
    opening: 15000,
    deposits: 14000,
    withdrawals: 10600,
    earned: 1600,
    closing: 20000,
    returnPct: 7.1,
    benchmark: 0,
    drawdown: -0.3,
    days: 210,
    yield: 1600,
    price: 0
  },
  {
    name: 'WBTC',
    chain: 'Ethereum',
    opening: 0,
    deposits: 22000,
    withdrawals: 0,
    earned: 1000,
    closing: 23000,
    returnPct: (1000 / 22000) * 100,
    benchmark: 5.6,
    drawdown: -12.4,
    days: 95,
    yield: -200,
    price: 1200
  }
]
export const mockAccounting = {
  opening: 100000,
  deposits: 40000,
  withdrawals: 15000,
  earnings: 8000,
  closing: 133000,
  protocolReturn: 7.8,
  drawdown: -5.4,
  gas: 184,
  transactions: 18,
  yield: 5300,
  price: 2700,
  benchmark: 5.2
}
export const screenIdeas = [
  ['brief', 'Portfolio brief', 'Your portfolio, with the performance in focus.'],
  ['vaults', 'Vault relationships', 'What each vault did for your year.'],
  ['networks', 'Network footprint', 'Where your closing portfolio lives.'],
  ['activity', 'Decision calendar', 'Your actions alongside portfolio performance.'],
  ['continuity', 'Holding patterns', 'Time invested, return delivered.'],
  ['chapters', 'Three chapters', 'One chapter at a time. More substance in each.'],
  ['allocation', 'Allocation over time', 'A changing portfolio, shown in dollars.'],
  ['bridge', 'Money in → money out → earnings', 'Separate new capital from investment results.'],
  ['attribution', 'What drove your return?', 'Which vaults contributed to the dollar result?'],
  ['moves', 'Your largest moves', 'The decisions that changed your exposure.'],
  ['boundaries', 'The portfolio you ended with', 'Opening and closing allocations, side by side.'],
  ['underlying', 'Your exposure underneath', 'Look through the vault label.'],
  ['cost', 'The cost of moving', 'Transaction costs in context.'],
  ['benchmark', 'Your year versus holding', 'Compare like-for-like performance paths.'],
  ['migrations', 'Your migration story', 'Follow capital between vaults.'],
  ['drivers', 'Yield versus asset prices', 'Two very different sources of performance.'],
  ['milestones', 'Portfolio milestones', 'The moments your balance crossed a threshold.'],
  ['letter', 'Your year-end letter', 'A concise story, backed by the numbers.'],
  ['vault-detail', 'Individual vault performance', 'A complete performance card for one vault.'],
  ['vault-compare', 'Compare your vaults', 'Returns, drawdowns and earnings together.'],
  ['sankey', 'Allocation Sankey', 'See how vault allocations change across snapshots.']
] as const
export const mockNeeds: Record<string, string> = {
  sankey: 'Live strategy movements require transaction-linked vault debt updates.',
  allocation: 'Needs daily settled USD values by vault.',
  bridge: 'Needs reconciled annual cash flows and opening/closing valuations.',
  attribution: 'Dollar P&L contribution is shown; percentage return attribution still needs an agreed method.',
  moves: 'Needs priced events grouped into transactions.',
  boundaries: 'Needs per-vault valuations at both boundaries.',
  underlying: 'Needs historical underlying exposures and strategy weights.',
  cost: 'Needs gas receipts and historical native-token prices. Gas shown paid outside vault balances.',
  benchmark: 'Needs asset-matched benchmarks and agreed rebalance/weighting rules.',
  migrations: 'Needs verified receipt-linked movements, not proximity between transactions.',
  drivers: 'Needs annual yield/price decomposition with consistent pricing.',
  milestones: 'Needs settled USD history with cash-flow annotations.',
  letter: 'Needs reconciled financial data before this narrative can be personalized.',
  'vault-detail': 'Needs per-vault annual return, valuation and P&L accounting.',
  'vault-compare': 'Returns cover each holding period and are not annualized; different periods limit comparisons.'
}
export const money = (v: number) =>
  `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
export const signedPct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
// A deterministic schematic with an exact selected peak-to-trough decline.
export const mockPath = (end: number, dip = 5.4) => {
  const peak = end * 0.22
  const trough = (100 + peak) * (1 - dip / 100) - 100
  const anchors = [0, peak, trough, end * 0.65, end]
  return Array.from({ length: 25 }, (_, i) => {
    const segment = Math.min(3, Math.floor(i / 6))
    const fraction = (i - segment * 6) / 6
    return Number((anchors[segment]! + (anchors[segment + 1]! - anchors[segment]!) * fraction).toFixed(6))
  })
}
export const mockMonths = Array.from({ length: 11 }, (_, i) => {
  const path = mockPath(mockAccounting.protocolReturn, -mockAccounting.drawdown)
  const start = i === 0 ? 100 : 100 + path[Math.round((i / 11) * 24)]!
  const end = 100 + path[Math.round(((i + 1) / 11) * 24)]!
  return { month: String(i + 1).padStart(2, '0'), return: (end / start - 1) * 100 }
})

export const mockPortfolioPoints = Array.from({ length: 320 }, (_, i) => {
  const path = mockPath(mockAccounting.protocolReturn, -mockAccounting.drawdown)
  const position = (i / 319) * (path.length - 1)
  const start = Math.min(path.length - 2, Math.floor(position))
  return {
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    value: Number((100 + path[start]! + (path[start + 1]! - path[start]!) * (position - start)).toFixed(6))
  }
})
