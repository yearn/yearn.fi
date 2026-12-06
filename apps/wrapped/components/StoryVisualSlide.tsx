'use client'

import { AnimatedReturn } from '@wrapped/components/AnimatedReturn'
import { GovernanceSlide } from '@wrapped/components/GovernanceSlide'
import { HourlyActivityChart } from '@wrapped/components/HourlyActivityChart'
import { MonthlyActivityChart } from '@wrapped/components/MonthlyActivityChart'
import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { VaultHighlights } from '@wrapped/components/VaultHighlights'
import { VaultMarquee } from '@wrapped/components/VaultMarquee'
import { VaultResultSlide } from '@wrapped/components/VaultResultSlide'
import { isActivityCard, isBalanceCard, isHourlyActivityCard, isReturnCard, type TCard } from '@wrapped/lib/cards'
import { explorePortfolio } from '@wrapped/lib/experiments'
import type { TPortfolioBreakdown, TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TWrapped } from '@yearn/wrapped-contract'

export function StoryVisualSlide({
  card,
  payload,
  isDemo,
  vaultData,
  breakdown,
  balanceBreakdown = null
}: {
  card: TCard
  payload: TWrapped
  isDemo: boolean
  vaultData?: TStoryVaultData
  breakdown: TPortfolioBreakdown | null
  balanceBreakdown?: TStackedTimeline | null
}) {
  if (card.id.startsWith('governance-') && payload.highlights?.governance)
    return (
      <GovernanceSlide
        card={card}
        data={payload.highlights.governance}
        bundle={Boolean(payload.addresses?.length && payload.addresses.length > 1)}
      />
    )
  if (card.id === 'best-pps' || card.id === 'top-earnings' || card.id === 'total-earnings')
    return <VaultResultSlide card={card} vaultData={vaultData} />
  if (card.id === 'highlights')
    return (
      <>
        <header className="story-visual-title">
          <h1>{card.title}</h1>
        </header>
        <VaultHighlights payload={payload} vaultData={vaultData} />
      </>
    )
  const hourly = isHourlyActivityCard(card.id)
  const partialReturn = payload.return.partial
  const view = isReturnCard(card.id)
    ? 'brief'
    : isActivityCard(card.id) || hourly
      ? 'activity'
      : isBalanceCard(card.id)
        ? 'balance'
        : 'vaults'
  return (
    <>
      <header className="story-visual-title">
        <h1 className={view === 'brief' ? 'portfolio-return-heading' : undefined}>
          {view === 'brief' ? (
            <>
              <span className="portfolio-return-label">
                {partialReturn ? 'Partial Portfolio Return:' : 'Your Portfolio Return:'}
              </span>{' '}
              <AnimatedReturn value={partialReturn?.pct ?? payload.return.pct} />
            </>
          ) : view === 'balance' ? (
            <>
              Your Portfolio Balance: <span className="portfolio-balance-value">{card.value}</span>
            </>
          ) : view === 'vaults' ? (
            card.title
          ) : hourly ? (
            'Your activity by time of day.'
          ) : (
            'Your activity by month.'
          )}
        </h1>
      </header>
      <div className="screen-content" data-view={view}>
        {view === 'brief' ? (
          <PerformanceTimeline
            points={partialReturn?.points ?? payload.return.points}
            baselineDate={payload.return.baselineDate}
            coverageNote={partialReturn ? card.note : undefined}
            vaultResults={payload.highlights?.vaultResults}
            unit="index"
            interactive
            breakdown={breakdown}
            showBreakdown={card.id === 'return-breakdown'}
          />
        ) : view === 'balance' ? (
          <PerformanceTimeline
            points={card.chart?.map(({ label, ...point }) => ({ date: label, ...point })) ?? []}
            interactive
            breakdown={balanceBreakdown}
            showBreakdown={card.id === 'balance-breakdown'}
          />
        ) : view === 'vaults' ? (
          <VaultMarquee
            payload={payload}
            performance={vaultData?.performance}
            preparedIdentities={vaultData?.identities}
            images={vaultData?.images}
            isDemo={isDemo}
            showHeading={false}
          />
        ) : hourly ? (
          <HourlyActivityChart data={card.localHours} showBreakdown={card.id === 'hours-breakdown'} />
        ) : (
          <MonthlyActivityChart
            months={explorePortfolio(payload).months}
            periodReturn={payload.return.pct}
            showBreakdown={card.id === 'rhythm-breakdown'}
          />
        )}
      </div>
    </>
  )
}
