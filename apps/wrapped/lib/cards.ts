import { chainHoldings } from '@wrapped/lib/chainHoldings'
import {
  dollars,
  governanceRewardUsd,
  isDormantStory,
  longestHold,
  periodDays,
  snapshotLoyalty
} from '@wrapped/lib/highlights'
import { formatActivityHour, monthName, type TActivityBreakdownBar } from '@wrapped/lib/monthlyActivity'
import { walletPersona } from '@wrapped/lib/persona'
import type { TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import {
  type TBalanceCoverage,
  type TBundleRecapFacts,
  type TLivePerformance,
  type TLocalActivityHours,
  type TSnapshotStory,
  type TVaultIdentity,
  type TWrapped,
  type TWrappedVaultResults,
  vaultDustFilter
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
  loyalty?: { days: number; period?: number; vault: TVaultIdentity; lifetimeDays?: number }
  earlyVault?: { vault: TVaultIdentity; percent: number | null }
  annualizedPct?: number
  earningsUsd?: number
  personaArt?: string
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
  snapshot?: TSnapshotStory,
  bundleFacts?: TBundleRecapFacts,
  { forPublicImage = false }: { forPublicImage?: boolean } = {}
): TCard[] {
  const { highlights } = payload
  const eligibleHold = vaultDustFilter(highlights?.vaultBalances)
  const savedLoyalty = snapshotLoyalty(snapshot, eligibleHold)
  const lifetimeHold = bundleFacts?.longestHold ?? savedLoyalty?.hold
  const displayedLifetimeHold = lifetimeHold && lifetimeHold.days > 365 ? lifetimeHold : undefined
  // Light snapshots omit balance observations and use the eligibility decided at export time.
  const canUseAnnualHold = !snapshot?.insights.dust || Boolean(highlights?.vaultBalances?.length)
  const annualHold = canUseAnnualHold ? longestHold(payload.vaults.filter(eligibleHold)) : undefined
  const annualDays = Math.floor(annualHold?.longestStreakDays ?? 0)
  const longest = annualHold ?? displayedLifetimeHold
  const longestVault =
    longest &&
    (identities.find(
      (vault) => vault.chainId === longest.chainId && vault.address.toLowerCase() === longest.address.toLowerCase()
    ) ??
      vaultIdentity(longest, null))
  const hold = lifetimeHold?.days ?? annualDays
  const holdComparison = bundleFacts?.longestHold ? bundleFacts.comparisons.loyalty : savedLoyalty?.rank
  const holdLine =
    lifetimeHold &&
    holdComparison?.kind === 'rank' &&
    holdComparison.metric === 'longest_hold_days_lifetime' &&
    holdComparison.value === hold
      ? `You held longer than ${Math.floor((holdComparison.beaten * 100) / holdComparison.population)}% of active Yearn users.`
      : 'Just hanging out, compounding.'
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
  const facts = snapshot?.story
  const dormant = isDormantStory(payload.vaults, facts)
  const early = bundleFacts?.earlyVault ?? (dormant ? undefined : facts?.earlyVaults[0])
  const earlyPercent = early?.depositedAfter == null ? null : Math.floor(early.depositedAfter * 100)
  const cards: TCard[] = [
    {
      ...common,
      id: 'identity',
      title: 'Your year in yVaults',
      value: payload.addresses ? name || 'Your wallet bundle' : `Hello ${name || 'Anon'}`,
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
        : 'No vault qualified for this comparison.',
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
            title: annualHold ? `Your longest hold in ${payload.period.year}` : 'Your longest-ever hold:',
            value: longestVault.name,
            line: holdLine,
            loyalty: {
              vault: longestVault,
              days: annualHold ? annualDays : hold,
              period: annualHold ? periodDays(payload.period) : undefined,
              lifetimeDays: annualHold ? displayedLifetimeHold?.days : undefined
            }
          }
        ]
      : []),
    ...(early
      ? [
          {
            ...common,
            id: 'snapshot-early',
            title: 'You got it early',
            value: early.label,
            line: earlyPercent === null ? '' : 'of indexed depositors came after you.',
            earlyVault: {
              vault:
                identities.find(
                  ({ chainId, address }) =>
                    chainId === early.chainId && address.toLowerCase() === early.address.toLowerCase()
                ) ?? vaultIdentity(early, null),
              percent: earlyPercent
            }
          }
        ]
      : []),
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
          localHours?.byType
            ? {
                ...common,
                id: 'hours-breakdown',
                title: 'Your hourly activity by type',
                value: `${number(totalEvents)} indexed events`,
                line: 'Your local hourly activity across Yearn vaults.',
                note: `Indexed events by type · ${localHours.timeZone}`,
                localHours,
                activityByType: localHours.counts.map((count, hour) => ({
                  label: formatActivityHour(hour),
                  count,
                  byType: localHours.byType?.[hour]
                }))
              }
            : {
                ...common,
                id: 'hours',
                title: 'Your activity by time of day',
                value: localHours
                  ? formatActivityHour(localHours.counts.indexOf(Math.max(...localHours.counts)))
                  : 'Unavailable',
                line: localHours ? 'Your busiest local hour.' : 'Local activity history is unavailable.',
                chart: localHours?.counts.map((value, hour) => ({ label: formatActivityHour(hour), value })),
                chartKind: 'bars' as const,
                note: localHours
                  ? `Indexed events · ${localHours.timeZone}. Tied hours use the earliest local hour.`
                  : '',
                localHours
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
  const hasEarnings = !governanceOnly && !forPublicImage && earningsUsd !== null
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
          ...(rewardUsd === null || forPublicImage ? [] : [{ label: 'Governance rewards', value: dollars(rewardUsd) }]),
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
  const persona = walletPersona(payload, identities, snapshot, bundleFacts?.earlyVault)
  const personaCard: TCard = {
    ...common,
    id: 'persona',
    title: 'Your Yearn personality',
    value: persona.name,
    line: persona.line,
    note: persona.reason,
    personaArt: persona.art
  }
  if (governanceOnly) return [cards[0]!, ...governanceSlides, personaCard, summary]
  const year = bundleFacts?.yearnYear ?? (dormant ? facts?.yearnYear : null)
  const snapshotCards = year?.activeWallets
    ? [
        {
          ...common,
          id: 'snapshot-year',
          title: 'Yearn in 2026',
          value: `${number(year.activeWallets)} active wallets`,
          line: `${number(year.deposits)} deposits across ${number(year.vaults)} vaults on ${year.chains} chains.`,
          note: bundleFacts ? `Through ${prettyDate(bundleFacts.through)}.` : ''
        }
      ]
    : []
  return [cards[0]!, ...snapshotCards, ...cards.slice(1), personaCard, summary]
}
