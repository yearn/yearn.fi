import { dollars, longestHold } from '@wrapped/lib/highlights'
import { formatActivityHour, monthName } from '@wrapped/lib/monthlyActivity'
import { busiestHour, getPersona, periodDays, personas } from '@wrapped/lib/persona'
import { buildPortfolioBreakdown } from '@wrapped/lib/portfolioBreakdown'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TWrapped, TWrappedVaultResults } from '@yearn/wrapped-contract'

export const cardIds = [
  'identity',
  'vaults',
  'governance-balances',
  'governance-rewards',
  'governance-votes',
  'earned',
  'growth',
  'mvp',
  'loyalty',
  'rhythm',
  'persona',
  'summary',
  'empty',
  'missed',
  'start'
] as const
export type TCardId = (typeof cardIds)[number]
export type TFact = { label: string; value: string }
type TWinner = NonNullable<TWrappedVaultResults['earnings']['winner'] | TWrappedVaultResults['pps']['winner']>
export type TCard = {
  id: TCardId
  title: string
  line: string
  note?: string
  facts?: TFact[]
  resultVault?: TWinner
  usd?: number
  pct?: number
  chart?: Array<{ date: string; value: number | null }>
}
export const shortAddress = (address: string) => address.slice(0, 6) + '…' + address.slice(-4)
export const pct = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2) + '%'
export const dateRange = (end: string) =>
  'Jan 1 – ' + new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(end))
const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')

export function buildDeck(
  payload: TWrapped,
  {
    name,
    isDemo = false,
    vaultData,
    localHours = payload.activity.localHours
  }: {
    name?: string
    isDemo?: boolean
    vaultData?: TStoryVaultData
    localHours?: TWrapped['activity']['localHours']
  } = {}
) {
  const breakdown = buildPortfolioBreakdown(payload, vaultData)
  const persona = getPersona(payload, vaultData?.identities, localHours)
  const longest = longestHold(payload.vaults)
  const results = payload.highlights?.vaultResults
  const usd = results?.earnings.totalUsd
  const positive = usd != null && usd > 0
  const earnings = results?.earnings.winner
  const pps = results?.pps.winner
  const winner = positive && earnings && earnings.usd > 0 ? earnings : pps && pps.pct > 0 ? pps : undefined
  const same = (a: typeof winner, b: typeof earnings | typeof pps) =>
    a && b && a.chainId === b.chainId && a.address.toLowerCase() === b.address.toLowerCase()
  const winUsd = same(winner, earnings) && earnings && earnings.usd > 0 ? earnings.usd : undefined
  const winPct = same(winner, pps) && pps ? pps.pct : undefined
  const days = periodDays(payload.period)
  const hold = longest?.longestStreakDays ?? 0
  const vaults = payload.vaults.length
  const chains = payload.coverage.chains.length
  const holding = payload.vaults.filter((v) => v.stillHolding).length
  const range = dateRange(payload.period.end)
  const moves = payload.activity.monthly.reduce((n, m) => n + m.count, 0)
  const month = payload.activity.monthly.toSorted((a, b) => b.count - a.count).at(0)
  const hour = busiestHour(localHours)
  const note = (covered: number | undefined) =>
    results && covered != null && covered < results.vaultCount
      ? 'Based on ' + covered + ' of ' + results.vaultCount + ' vaults'
      : undefined
  const facts: TFact[] = [
    { label: 'Persona', value: persona.name },
    ...(positive ? [{ label: 'Earned', value: dollars(usd) }] : []),
    ...(winner ? [{ label: 'MVP', value: winner.label }] : []),
    ...(hold > 0 ? [{ label: 'Longest hold', value: count(hold, 'day') }] : []),
    { label: 'Vaults', value: String(vaults) },
    { label: 'Chains', value: String(chains) }
  ]
  const cards: TCard[] = [
    {
      id: 'identity',
      title:
        'Hello ' + (name || (isDemo ? 'Explorer' : payload.addresses ? 'Yearn crew' : shortAddress(payload.address))),
      line: 'Your 2026 in Yearn · ' + range
    },
    {
      id: 'vaults',
      title: count(vaults, 'vault') + '. ' + count(chains, 'chain') + '.',
      line: holding + ' still working for you.'
    }
  ]
  if (positive)
    cards.push({
      id: 'earned',
      title: 'You earned ' + dollars(usd),
      usd,
      line:
        usd < 10
          ? 'That’s ' + count(Math.floor(usd / 4), 'coffee') + ' your vaults bought you.'
          : usd <= 1000
            ? 'About ' + dollars(usd / days) + ' a day, earned while you slept.'
            : dollars(usd) + ' you didn’t have to work for.',
      note: note(results?.earnings.covered)
    })
  if (breakdown && breakdown.totalPoints.filter((p) => p.value !== null).length >= 2)
    cards.push({
      id: 'growth',
      title: positive ? 'How it grew' : 'Your earnings over time',
      line: 'Earnings over 2026, by day.',
      chart: breakdown.totalPoints,
      note: note(results?.earnings.covered)
    })
  if (winner)
    cards.push({
      id: 'mvp',
      title: 'Your MVP: ' + winner.label,
      line: [
        winUsd != null ? 'Earned ' + dollars(winUsd) : '',
        winPct != null ? pct(winPct) + ' while you held it' : ''
      ]
        .filter(Boolean)
        .join(' · '),
      resultVault: winner,
      usd: winUsd,
      pct: winPct,
      chart: winner.points,
      note: note('usd' in winner ? results?.earnings.covered : results?.pps.covered)
    })
  if (longest && hold >= 30)
    cards.push({
      id: 'loyalty',
      title: count(hold, 'day') + ' with ' + longest.label,
      line: 'No panic. Just compounding.'
    })
  if (moves >= 5 && month)
    cards.push({
      id: 'rhythm',
      title: 'Busiest month: ' + monthName(month.month, 'long') + '.',
      line: hour === null ? count(moves, 'move') + ' this year.' : 'Favourite hour: ' + formatActivityHour(hour) + '.',
      note: 'Months in UTC.' + (localHours ? ' Hours in ' + localHours.timeZone + '.' : '')
    })
  const governance = payload.highlights?.governance
  const governanceCards: TCard[] = governance
    ? [
        { id: 'governance-balances', title: 'Your governance positions', line: '' },
        {
          id: 'governance-rewards',
          title: 'Your governance rewards',
          line: 'Rewards earned during the recap, including unclaimed rewards.'
        },
        { id: 'governance-votes', title: 'Your Yearn proposal votes', line: '' }
      ]
    : []
  cards.push(
    ...governanceCards,
    { id: 'persona', title: 'You are a ' + persona.name, line: personas[persona.name] },
    {
      id: 'summary',
      title: 'My Yearn 2026',
      line: '',
      facts,
      note: positive ? note(results?.earnings.covered) : undefined
    }
  )
  return {
    cards: governance && !vaults && !moves ? [cards[0]!, ...governanceCards] : cards,
    breakdown,
    persona,
    goTo: payload.highlights?.goTo?.label,
    longest,
    hold,
    days,
    winner,
    range,
    usd: positive ? usd : undefined,
    pct: payload.return.pct,
    vaults,
    chains,
    holding,
    month: month ? month.month : undefined,
    hour,
    moves,
    partial: payload.period.partial,
    end: payload.period.end
  }
}
export type TDeck = ReturnType<typeof buildDeck>
