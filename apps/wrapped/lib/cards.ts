import { chainHoldings } from '@wrapped/lib/chainHoldings'
import { dollars, governanceRewardUsd, longestHold } from '@wrapped/lib/highlights'
import { formatActivityHour, monthName, type TActivityBreakdownBar } from '@wrapped/lib/monthlyActivity'
import type { TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import type {
  TBalanceCoverage,
  TLivePerformance,
  TLocalActivityHours,
  TSnapshotStory,
  TVaultIdentity,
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
  flowDays?: TWrapped['activity']['portfolioFlowDays']
  chainBreakdown?: TStackedTimeline
  chartKind?: 'line' | 'bars'
  activityByType?: TActivityBreakdownBar[]
  localHours?: TLocalActivityHours
  resultVault?:
    | NonNullable<TWrappedVaultResults['earnings']['winner']>
    | NonNullable<TWrappedVaultResults['pps']['winner']>
  loyalty?: { days: number; period: number; vault: TVaultIdentity }
  annualizedPct?: number
  earningsUsd?: number
}
const number = (value: number): string => new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
const signed = (value: number): string => `${value > 0 ? '+' : ''}${number(value)}%`
export const shortAddress = (address: string): string => `${address.slice(0, 6)}…${address.slice(-4)}`
export const isReturnCard = (id: string): boolean => id === 'return' || id === 'return-breakdown'
export const isBalanceCard = (id: string): boolean => id === 'balance-flows' || id === 'balance-breakdown'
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
  balance: TLivePerformance['balance'] = [],
  identities: TVaultIdentity[] = [],
  snapshot?: TSnapshotStory
): TCard[] {
  const longest = longestHold(payload.vaults)
  const longestVault =
    longest &&
    (identities.find(
      (vault) => vault.chainId === longest.chainId && vault.address.toLowerCase() === longest.address.toLowerCase()
    ) ??
      vaultIdentity(longest, null))
  const hold = Math.floor(longest?.longestStreakDays ?? 0)
  const { highlights } = payload
  const holdings = chainHoldings(payload)
  const results = highlights?.vaultResults
  const ppsWinner = results?.pps.winner
  const heldDays =
    ppsWinner &&
    payload.vaults.find(
      (v) => v.chainId === ppsWinner.chainId && v.address.toLowerCase() === ppsWinner.address.toLowerCase()
    )?.heldDays
  const annualizedPct =
    ppsWinner && heldDays != null && heldDays > 0
      ? 100 * Math.expm1((Math.log1p(ppsWinner.pct / 100) * 365) / heldDays)
      : undefined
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
    value: closingBalance?.value == null ? 'Unavailable' : dollars(closingBalance.value),
    line: `Yearn vault balance in USD as of ${prettyDate(payload.period.end)}.`,
    chart: balance.map(({ date, ...point }) => ({ label: date, ...point })),
    note: balance.some(({ coverage }) => coverage === 'partial') ? 'Dashed line shows partial balances.' : '',
    chartKind: 'line' as const
  }
  const governance = highlights?.governance
  const rewardUsd = governanceRewardUsd(governance?.rewards, governance?.rewardSharePriceUsd)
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
          value: rewardUsd === null ? 'Unavailable' : dollars(rewardUsd),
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
      title: 'Your Portfolio Return',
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
      title: 'Portfolio Return by Vault',
      value: returnPct === null ? 'Still a story.' : signed(returnPct),
      line: 'How each vault contributed to your portfolio return.',
      note: partialReturn
        ? partialReturnNote
        : 'Contributions in percentage points of the portfolio Growth Index return.',
      chart: returnPoints.map(({ date, value }) => ({ label: date, value })),
      chartKind: 'line'
    },
    ...(payload.activity.portfolioFlowDays
      ? [
          {
            ...balanceSlide,
            id: 'balance-flows',
            title: 'Portfolio Balance Activity',
            flowDays: payload.activity.portfolioFlowDays
          }
        ]
      : []),
    { ...balanceSlide, id: 'balance-breakdown', title: 'Portfolio Balance by Vault' },
    {
      ...common,
      id: 'best-pps',
      title: 'Your best-performing vault',
      annualizedPct: Number.isFinite(annualizedPct) ? annualizedPct : undefined,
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
    ...(longestVault && hold >= 30
      ? [
          {
            ...common,
            id: 'loyalty',
            title: 'Your longest hold:',
            value: longestVault.name,
            line: 'Just hanging out, compounding.',
            loyalty: {
              vault: longestVault,
              days: hold,
              period: Math.max(1, 1 + (Date.parse(payload.period.end) - Date.parse(payload.period.start)) / 86_400_000)
            }
          }
        ]
      : []),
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
    ...(holdings
      ? [
          {
            ...common,
            id: 'highlights',
            title: 'Your holdings by chain',
            value: `${holdings.breakdown.series.length} chains`,
            line: 'Vault balances in USD over the recap year.',
            chart: holdings.chart,
            chainBreakdown: holdings.breakdown
          }
        ]
      : []),
    ...governanceSlides
  ]
  const governanceOnly = governance && !totalEvents && !payload.vaults.length
  const vaultCount = payload.vaults.length
  const hasEarnings = !governanceOnly && earningsUsd !== null
  const summary: TCard = {
    ...common,
    id: 'summary',
    title: 'yearn wrapped',
    note: payload.period.end.slice(0, 4),
    value: governanceOnly ? String(governance.symbols.length) : hasEarnings ? dollars(earningsUsd) : String(vaultCount),
    line: governanceOnly
      ? 'governance positions'
      : hasEarnings
        ? 'in vault earnings'
        : vaultCount === 1
          ? 'vault held'
          : 'vaults held',
    facts: governanceOnly
      ? [
          ...(rewardUsd === null ? [] : [{ label: 'Governance rewards', value: dollars(rewardUsd) }]),
          ...(governance.ballots === null ? [] : [{ label: 'Ballots cast', value: String(governance.ballots.length) }])
        ]
      : [
          ...(hasEarnings
            ? [{ label: vaultCount === 1 ? 'Vault held' : 'Vaults held', value: String(vaultCount) }]
            : []),
          ...(payload.return.pct === null || partialReturn
            ? []
            : [
                {
                  label: 'Portfolio return',
                  value: (payload.return.pct > 0 ? '+' : '') + payload.return.pct.toFixed(2) + '%'
                }
              ]),
          ...(hold > 0 ? [{ label: 'Longest hold', value: hold + (hold === 1 ? ' day' : ' days') }] : [])
        ]
  }
  if (governanceOnly) return [cards[0]!, ...governanceSlides, summary]
  const facts = snapshot?.story
  const dormant =
    facts?.ownMoves === 0 &&
    payload.vaults.every(
      (vault) =>
        !vault.stillHolding ||
        facts.retiredVaults.some(
          ({ chainId, address }) => chainId === vault.chainId && address.toLowerCase() === vault.address.toLowerCase()
        )
    )
  const first = facts?.firstDeposit
  const early = facts?.earlyVaults[0]
  const year = facts?.yearnYear
  const missed = facts?.missed
  const firstDate = first && new Date(first.timestamp * 1000)
  const snapshotCards = [
    ...(first && firstDate && !dormant && (payload.firstActivity ?? 0) >= Date.parse(payload.period.start) / 1000
      ? [
          {
            ...common,
            id: 'snapshot-first',
            title: 'Your first Yearn deposit',
            value: first.label ?? 'Yearn',
            line: `It started on ${prettyDate(firstDate.toISOString().slice(0, 10))}.`
          }
        ]
      : []),
    ...(early && !dormant
      ? [
          {
            ...common,
            id: 'snapshot-early',
            title: 'You got in early',
            value: early.label,
            line: `You deposited on day ${early.day}.`,
            note:
              early.depositedAfter === null
                ? ''
                : `${Math.floor(early.depositedAfter * 100)}% of depositors came after you.`
          }
        ]
      : []),
    ...(dormant && year?.activeWallets
      ? [
          {
            ...common,
            id: 'snapshot-year',
            title: 'Yearn in 2026',
            value: `${number(year.activeWallets)} active wallets`,
            line: `${number(year.deposits)} deposits across ${number(year.vaults)} vaults on ${year.chains} chains.`
          }
        ]
      : []),
    ...(dormant && missed && missed.returnPct >= 3
      ? [
          {
            ...common,
            id: 'snapshot-missed',
            title: 'Here’s what you missed',
            value: missed.label,
            line: `${signed(missed.returnPct)} vault return this year.`
          }
        ]
      : [])
  ]
  return [cards[0]!, ...snapshotCards, ...cards.slice(1), summary]
}
