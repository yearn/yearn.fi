import { longestHold } from '@wrapped/lib/highlights'
import type { TLocalActivityHours, TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'

export const personas = {
  'Diamond Hands': 'You held through everything.',
  'Chain Hopper': 'Yield has no borders.',
  'Vault Collector': 'You tried them all.',
  'Night Owl': 'Your deposits come out at night.',
  'Early Bird': 'Yield before breakfast.',
  'Stable Farmer': 'Steady. Stable. Compounding.',
  'Active Allocator': 'Always rebalancing.',
  'Set & Forget': 'You set it. Yearn did the rest.',
  'Yearn Explorer': 'Your Yearn story has begun.'
} as const
export type TPersona = keyof typeof personas
export const personaWithArticle = (name: TPersona) =>
  (name === 'Early Bird' || name === 'Active Allocator' ? 'an ' : 'a ') + name
export const personaArt = (name: TPersona) =>
  '/personas/ink-' + name.toLowerCase().replace('&', 'and').replaceAll(' ', '-') + '.png'
export const periodDays = ({ start, end }: TWrapped['period']) =>
  Math.max(1, 1 + (Date.parse(end) - Date.parse(start)) / 86_400_000)
export const busiestHour = (hours?: TLocalActivityHours) =>
  hours && Math.max(...hours.counts) > 0 ? hours.counts.indexOf(Math.max(...hours.counts)) : null
const stableSymbols = new Set([
  'USDC',
  'USDC.E',
  'USDBC',
  'USDT',
  'USDT.E',
  'USDT0',
  'DAI',
  'USDS',
  'SUSDS',
  'SDAI',
  'LUSD',
  'BOLD',
  'CRVUSD',
  'FRAX',
  'FRXUSD',
  'GHO',
  'DOLA',
  'PYUSD',
  'USDE',
  'SUSDE',
  'USDP',
  'USD0',
  'USD1',
  'USDF',
  'GUSD',
  'TUSD',
  'USDD',
  'YVUSD'
])

export function getPersona(payload: TWrapped, identities: TVaultIdentity[] = [], hours = payload.activity.localHours) {
  const { activity, vaults } = payload
  const hour = busiestHour(hours)
  const moves = activity.monthly.reduce((sum, month) => sum + month.count, 0)
  const identified = new Map(
    identities.map((v) => [v.chainId + ':' + v.address.toLowerCase(), v.assetSymbol.toUpperCase()])
  )
  const stableCount = vaults.filter((v) =>
    stableSymbols.has(identified.get(v.chainId + ':' + v.address.toLowerCase()) ?? '')
  ).length
  const rules: Array<[TPersona, boolean]> = [
    ['Diamond Hands', (longestHold(vaults)?.longestStreakDays ?? 0) >= 0.8 * periodDays(payload.period)],
    ['Chain Hopper', payload.coverage.chains.length >= 3],
    ['Vault Collector', vaults.length >= 6],
    ['Night Owl', moves >= 5 && hour !== null && hour <= 4],
    ['Early Bird', moves >= 5 && hour !== null && hour >= 5 && hour <= 8],
    ['Stable Farmer', vaults.length > 0 && stableCount / vaults.length >= 0.7],
    ['Active Allocator', activity.deposits + activity.withdrawals >= 20],
    ['Set & Forget', activity.deposits <= 2 && vaults.some((v) => v.stillHolding)]
  ]
  const matches = rules.filter(([, match]) => match).map(([name]) => name)
  return { name: matches[0] ?? ('Yearn Explorer' as TPersona), traits: matches.slice(1, 3) }
}
