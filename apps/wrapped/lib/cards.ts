import { dollars, longestHold } from '@wrapped/lib/highlights'
import { formatActivityHour, monthName, type TActivityBreakdownBar } from '@wrapped/lib/monthlyActivity'
import type {
  TBalanceCoverage,
  TLivePerformance,
  TLocalActivityHours,
  TWrapped,
  TWrappedVaultResults
} from '@yearn/wrapped-contract'

export type TCard = {
  id: string
  title: string
  value: string
  line: string
  note: string
  facts: Array<{ label: string; value: string }>
  chart?: Array<{ label: string; value: number | null; coverage?: TBalanceCoverage }>
  chartKind?: 'line' | 'bars'
  activityByType?: TActivityBreakdownBar[]
  localHours?: TLocalActivityHours
  resultVault?:
    | NonNullable<TWrappedVaultResults['earnings']['winner']>
    | NonNullable<TWrappedVaultResults['pps']['winner']>
  earningsUsd?: number
}
const number = (value: number): string => new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
const signed = (value: number): string => `${value > 0 ? '+' : ''}${number(value)}%`
export const shortAddress = (address: string): string => `${address.slice(0, 6)}…${address.slice(-4)}`
export const isReturnCard = (id: string): boolean => id === 'return' || id === 'return-breakdown'
export const isBalanceCard = (id: string): boolean => id === 'balance' || id === 'balance-breakdown'
export const isActivityCard = (id: string): boolean => id === 'rhythm' || id === 'rhythm-breakdown'
export const isHourlyActivityCard = (id: string): boolean => id === 'hours' || id === 'hours-breakdown'
const prettyDate = (date: string): string =>
  new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(date)
  )

export function buildCards(
  payload: TWrapped,
  name?: string,
  isDemo = false,
  localHours = payload.activity.localHours,
  balance: TLivePerformance['balance'] = []
): TCard[] {
  const longest = longestHold(payload.vaults)
  const { highlights } = payload
  const latestChainBalances = highlights?.chainBalances.at(-1)
  const goTo = highlights?.goTo
  const results = highlights?.vaultResults
  const ppsWinner = results?.pps.winner
  const earningsWinner = results?.earnings.winner
  const earningsUsd = results?.earnings.totalUsd ?? null
  const coverageNote = (covered: number) =>
    results && covered < results.vaultCount
      ? `Includes ${covered} of ${results.vaultCount} vaults with available data.`
      : ''
  const ppsNote = coverageNote(results?.pps.covered ?? 0)
  const earningsNote = coverageNote(results?.earnings.covered ?? 0)
  const earningsLine =
    earningsUsd === null
      ? 'Vault earnings are unavailable.'
      : earningsUsd < 0
        ? `Your vaults lost ${dollars(-earningsUsd)} this year.`
        : `You earned ${dollars(earningsUsd)} this year from your vaults.`
  const totalEvents = payload.activity.monthly.reduce((sum, month) => sum + month.count, 0)
  const busiest = payload.activity.monthly.toSorted((a, b) => b.count - a.count)[0]
  const closingBalance = balance.find(({ date }) => date === payload.period.end)
  const common = { facts: [] as TCard['facts'], note: '' }
  const partialReturn = payload.return.partial
  const returnPct = partialReturn?.pct ?? payload.return.pct
  const returnPoints = partialReturn?.points ?? payload.return.points
  const partialReturnNote = 'Includes vaults with enough pricing data to calculate returns.'
  const balanceSlide = {
    ...common,
    value:
      closingBalance?.value == null
        ? 'Unavailable'
        : `${dollars(closingBalance.value)}${closingBalance.coverage === 'partial' ? ' (partial)' : ''}`,
    line: `Yearn vault balance in USD as of ${prettyDate(payload.period.end)}.`,
    chart: balance.map(({ date, ...point }) => ({ label: date, ...point })),
    note: balance.some(({ coverage }) => coverage === 'partial') ? 'Dashed line shows partial balances.' : '',
    chartKind: 'line' as const
  }
  const governance = highlights?.governance
  const governanceSlides: TCard[] = governance
    ? [
        {
          ...common,
          id: 'governance-balances',
          title: 'Your governance positions',
          value: 'Monthly balances',
          line: 'Token balances at each month-end and the recap cutoff.'
        },
        {
          ...common,
          id: 'governance-rewards',
          title: 'Your governance rewards',
          value:
            governance.rewards === null
              ? 'Unavailable'
              : new Intl.NumberFormat('en', { maximumFractionDigits: 6 }).format(governance.rewards) + ' USDC-1',
          line: 'Rewards earned during the recap, including unclaimed rewards.'
        },
        {
          ...common,
          id: 'governance-votes',
          title: 'Your Yearn proposal votes',
          value: governance.ballots === null ? 'Unavailable' : String(governance.ballots.length),
          line: 'Proposal ballots cast during the recap.'
        }
      ]
    : []
  const cards: TCard[] = [
    {
      ...common,
      id: 'identity',
      title: 'Your year in yVaults',
      value: `Hello ${name || 'Anon'}`,
      line: `${isDemo ? 'Fictional demo. ' : ''}Every portfolio has a story. Here’s yours.`,
      note: ''
    },
    {
      ...common,
      id: 'vaults',
      title: 'All your Vaults this year.',
      value: String(payload.vaults.length),
      line: payload.vaults.length === 1 ? 'You found your place.' : 'A little exploration. A lot of possibility.',
      facts: [
        { value: String(payload.vaults.filter((vault) => vault.stillHolding).length), label: 'still holding' },
        { value: String(payload.coverage.chains.length), label: 'chains' }
      ],
      note: 'Vault families held during the recap period. Includes positions opened before 2026.'
    },
    {
      ...common,
      id: 'total-earnings',
      title: earningsUsd === null ? 'Your vault earnings' : earningsUsd < 0 ? 'Your vaults lost' : 'You earned',
      earningsUsd: earningsUsd ?? undefined,
      value: earningsUsd === null ? 'Unavailable' : dollars(earningsUsd),
      line: earningsLine,
      note: earningsUsd === null ? '' : earningsNote
    },
    {
      ...common,
      id: 'return',
      title: partialReturn ? 'Partial Portfolio Return' : 'Your Portfolio Return',
      value: returnPct === null ? 'Still a story.' : signed(returnPct),
      line: returnPct === null ? 'Your return needs more data.' : 'Your calendar-year Growth Index return.',
      note: partialReturn
        ? partialReturnNote
        : returnPct === null
          ? 'Incomplete pricing or index coverage. Missing data is not zero return.'
          : `Estimated protocol performance using Yearn Portfolio’s Growth Index. Baseline: ${payload.return.baselineDate}. Through ${payload.period.end}. Not personal profit or USD earnings.`,
      chart: returnPoints.map(({ date, value }) => ({ label: date, value })),
      chartKind: 'line' as const
    },
    {
      ...common,
      id: 'return-breakdown',
      title: partialReturn ? 'Partial Portfolio Return by Vault' : 'Portfolio Return by Vault',
      value: returnPct === null ? 'Still a story.' : signed(returnPct),
      line: 'How each vault contributed to your portfolio return.',
      note: partialReturn
        ? partialReturnNote
        : 'Contributions in percentage points of the portfolio Growth Index return.',
      chart: returnPoints.map(({ date, value }) => ({ label: date, value })),
      chartKind: 'line'
    },
    { ...balanceSlide, id: 'balance', title: 'Your Portfolio Balance' },
    { ...balanceSlide, id: 'balance-breakdown', title: 'Portfolio Balance by Vault' },
    {
      ...common,
      id: 'best-pps',
      title: 'Your best-performing vault',
      resultVault: ppsWinner ?? undefined,
      value: ppsWinner ? `${ppsWinner.pct > 0 ? '+' : ''}${ppsWinner.pct.toFixed(2)}%` : 'Unavailable',
      line: ppsWinner
        ? `${ppsWinner.label} · Price per share growth while you held it`
        : 'Vault PPS history is unavailable.',
      note: ppsWinner ? ppsNote : '',
      chart: ppsWinner?.points.map(({ date, value }) => ({ label: date, value })),
      chartKind: 'line'
    },
    {
      ...common,
      id: 'top-earnings',
      title: earningsWinner && earningsWinner.usd < 0 ? 'Your top vault by USD return' : 'Your highest-earning vault',
      resultVault: earningsWinner ?? undefined,
      value: earningsWinner ? dollars(earningsWinner.usd) : 'Unavailable',
      line: earningsWinner ? `${earningsWinner.label} · Vault yield in USD` : 'Vault earnings are unavailable.',
      note: earningsWinner ? earningsNote : '',
      chart: earningsWinner?.points?.map(({ date, value }) => ({ label: date, value })),
      chartKind: 'line'
    },
    {
      ...common,
      id: 'rhythm',
      title: 'Your activity by month',
      value: busiest?.count
        ? new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(`${busiest.month}-01`))
        : 'Quietly holding.',
      line: busiest?.count
        ? `${busiest.count} indexed events in your busiest month.`
        : 'No new indexed activity. Existing positions still count.',
      chart: payload.activity.monthly.map((month) => ({ label: month.month, value: month.count })),
      chartKind: 'bars' as const,
      note: 'UTC months. No activity is not the same as no holdings.'
    },
    {
      ...common,
      id: 'rhythm-breakdown',
      title: 'Your activity by type',
      value: `${number(totalEvents)} indexed events`,
      line: 'Your monthly activity across Yearn vaults.',
      note: 'Number of indexed events by type · UTC',
      activityByType: payload.activity.monthly.map(({ month, count, byType }) => ({
        label: monthName(month, 'short'),
        count,
        byType
      }))
    },
    ...(totalEvents > 0
      ? [
          {
            ...common,
            id: 'hours',
            title: 'Your activity by time of day',
            value: localHours
              ? formatActivityHour(localHours.counts.indexOf(Math.max(...localHours.counts)))
              : 'Unavailable',
            line: localHours ? 'Your busiest local hour.' : 'Local activity history is unavailable.',
            chart: localHours?.counts.map((value, hour) => ({ label: formatActivityHour(hour), value })),
            chartKind: 'bars' as const,
            note: localHours ? `Indexed events · ${localHours.timeZone}. Tied hours use the earliest local hour.` : '',
            localHours
          },
          {
            ...common,
            id: 'hours-breakdown',
            title: 'Your hourly activity by type',
            value: `${number(totalEvents)} indexed events`,
            line: localHours
              ? 'Your local hourly activity across Yearn vaults.'
              : 'Local activity history is unavailable.',
            note: localHours ? `Indexed events by type · ${localHours.timeZone}` : '',
            localHours,
            activityByType: localHours?.counts.map((count, hour) => ({
              label: formatActivityHour(hour),
              count,
              byType: localHours.byType?.[hour]
            }))
          }
        ]
      : []),
    {
      ...common,
      id: 'highlights',
      title: 'More vault stats',
      value: latestChainBalances ? `${highlights?.depositChains.length} deposit chains` : 'More vault stats',
      line: latestChainBalances
        ? `Vault balances on ${prettyDate(latestChainBalances.date)} · USD`
        : 'Longest hold and most deposits',
      facts: [
        ...(longest
          ? [{ label: `${longest.label} · Longest hold`, value: `${number(longest.longestStreakDays)} days` }]
          : []),
        ...(goTo ? [{ label: `${goTo.label} · Your go-to`, value: `${number(goTo.deposits)} deposits` }] : [])
      ],
      note:
        latestChainBalances?.values
          .map(({ chainId, usd, coverage }) => {
            const chain = highlights?.depositChains.find(({ id }) => id === chainId)?.name ?? `Chain ${chainId}`
            return `${chain} ${usd === null ? 'unavailable' : dollars(usd)}${coverage === 'partial' ? ' (partial)' : ''}`
          })
          .join(' · ') ?? ''
    },
    ...governanceSlides
  ]
  return governance && !totalEvents && !payload.vaults.length ? [cards[0]!, ...governanceSlides] : cards
}
