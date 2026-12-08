'use client'

import { GovernanceSlide } from '@wrapped/components/GovernanceSlide'
import { HourlyActivityChart } from '@wrapped/components/HourlyActivityChart'
import { LoyaltySlide } from '@wrapped/components/LoyaltySlide'
import { MonthlyActivityChart } from '@wrapped/components/MonthlyActivityChart'
import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { TimelineCounter } from '@wrapped/components/TimelineCounter'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import { VaultMarquee } from '@wrapped/components/VaultMarquee'
import { VaultResultSlide } from '@wrapped/components/VaultResultSlide'
import { isActivityCard, isBalanceCard, isHourlyActivityCard, isReturnCard, type TCard } from '@wrapped/lib/cards'
import { explorePortfolio } from '@wrapped/lib/experiments'
import type { TPortfolioBreakdown, TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { summaryPoster } from '@wrapped/lib/summaryPoster'
import type { TWrapped } from '@yearn/wrapped-contract'
import Image from 'next/image'
import { useRef } from 'react'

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
  const revealRef = useRef<SVGRectElement>(null)
  const bundleFacts = vaultData?.bundleFacts
  if (card.id === 'summary')
    return (
      <>
        <header className="story-visual-title">
          <h1>
            Your year with {/* biome-ignore lint/performance/noImgElement: serve the static SVG wordmark directly. */}
            <img className="summary-typemark" src="/yearn-text.svg" alt="Yearn" />
          </h1>
        </header>
        <picture className="summary-poster">
          <source media="(max-width: 600px)" srcSet={summaryPoster(card, isDemo, 'mobile')} />
          <img
            src={summaryPoster(card, isDemo)}
            alt={[
              card.title,
              card.note,
              card.value + ' ' + card.line,
              ...card.facts.map((fact) => fact.label + ' ' + fact.value)
            ].join('. ')}
          />
        </picture>
      </>
    )
  if (card.personaArt)
    return (
      <>
        <header className="story-visual-title">
          <h1>{card.title}</h1>
        </header>
        <div className="persona-stage">
          <div className="persona-poster">
            <Image className="persona-poster-art" src={card.personaArt} alt="" width={1200} height={1500} unoptimized />
            <Image
              className="persona-poster-brand"
              src="/yearn-wrapped-lockup.svg"
              alt="Yearn Wrapped"
              width={828}
              height={107}
              unoptimized
            />
            <div className="persona-poster-copy">
              {isDemo && <p className="persona-poster-label">Demo</p>}
              <h2>{card.value}</h2>
              <p>{card.line}</p>
              <p className="persona-poster-reason">{card.note}</p>
            </div>
          </div>
        </div>
      </>
    )
  const vaultHighlight = card.loyalty ?? card.earlyVault
  const lifetimeDays = card.loyalty?.lifetimeDays
  if (vaultHighlight)
    return (
      <>
        <header className="story-visual-title">
          <h1>{card.title}</h1>
        </header>
        <div className="vault-result-identity vault-highlight-identity">
          <VaultAssetLogo vault={vaultHighlight.vault} images={vaultData?.images} />
          <strong>{card.value}</strong>
        </div>
        <div className="vault-highlight-content">
          {card.loyalty ? (
            <LoyaltySlide days={card.loyalty.days} period={card.loyalty.period} />
          ) : card.earlyVault?.rank ? (
            <div className="vault-highlight-stat early-vault-comparison">
              <strong>{card.earlyVault.rank}</strong>
              <span>of depositors</span>
            </div>
          ) : null}
          {(lifetimeDays !== undefined || card.line) && (
            <div className="vault-highlight-caption">
              {lifetimeDays !== undefined && (
                <p className="loyalty-lifetime">
                  <span className="sr-only">Longest-ever hold </span>
                  {lifetimeDays.toLocaleString('en-US')} consecutive days
                </p>
              )}
              {card.line && <p>{card.line}</p>}
            </div>
          )}
        </div>
      </>
    )
  if (card.id.startsWith('snapshot-'))
    return (
      <>
        <header className="story-visual-title">
          <h1>{card.title}</h1>
        </header>
        <div className="screen-content snapshot-fact-card">
          <strong>{card.value}</strong>
          <p>{card.line}</p>
          {card.note && <p>{card.note}</p>}
        </div>
      </>
    )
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
        <div className="screen-content" data-view="balance">
          <PerformanceTimeline
            interactive
            showBreakdown
            byChain
            points={card.chart?.map(({ label, ...point }) => ({ date: label, ...point })) ?? []}
            breakdown={card.chainBreakdown}
          />
        </div>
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
  const closingBalance = view === 'balance' ? card.chart?.find(({ label }) => label === payload.period.end) : undefined
  const {
    vaults: vaultComparison,
    growth: returnComparison,
    rhythm: activityComparison
  } = bundleFacts?.comparisons ?? vaultData?.snapshotStory?.presentation.comparisons ?? {}
  return (
    <>
      <header className="story-visual-title">
        {view === 'brief' ? (
          <div className="portfolio-return-title">
            <h1>Your portfolio return:</h1>
            <div className="vault-result-metrics portfolio-return-metrics">
              <div className="vault-result-metric">
                <strong>
                  <TimelineCounter
                    revealRef={revealRef}
                    unit="percent"
                    value={partialReturn?.pct ?? payload.return.pct}
                  />
                </strong>
                <span>Absolute return</span>
              </div>
              <div
                className="vault-result-metric"
                title="Growth Index return compounded over 365 days from the portfolio baseline"
              >
                <strong>
                  <TimelineCounter revealRef={revealRef} unit="percent" value={card.annualizedPct ?? null} />
                </strong>
                <span>Annualized</span>
              </div>
            </div>
          </div>
        ) : (
          <h1>
            {view === 'balance' ? (
              <>
                Your Portfolio Balance:{' '}
                <TimelineCounter revealRef={revealRef} unit="usd" value={closingBalance?.value ?? null} />
              </>
            ) : view === 'vaults' ? (
              <span className="vaults-heading-text">{card.title}</span>
            ) : hourly ? (
              'Your activity by time of day.'
            ) : (
              'Your activity by month.'
            )}
          </h1>
        )}
        {card.id === 'vaults' && vaultComparison?.kind === 'rank' && vaultComparison.metric === 'vault_count' && (
          <p className="story-comparison">
            You held more vaults than {Math.floor((vaultComparison.beaten * 100) / vaultComparison.population)}% of
            Yearn active users
          </p>
        )}
        {view === 'brief' &&
          (bundleFacts || (payload.return.isComplete && !partialReturn)) &&
          returnComparison?.kind === 'rank' &&
          returnComparison.metric === 'return_pct' && (
            <p className="story-comparison">
              You had a better return than {Math.floor((returnComparison.beaten * 100) / returnComparison.population)}%
              of ranked Yearn wallets
            </p>
          )}
        {card.id === 'rhythm-breakdown' &&
          activityComparison?.kind === 'rank' &&
          activityComparison.metric === 'moves' &&
          activityComparison.value >= 40 && (
            <p className="story-comparison">
              You made more on-chain moves than{' '}
              {Math.floor((activityComparison.beaten * 100) / activityComparison.population)}% of ranked Yearn wallets
            </p>
          )}
      </header>
      <div className="screen-content" data-view={view}>
        {view === 'brief' ? (
          <PerformanceTimeline
            revealRef={revealRef}
            points={partialReturn?.points ?? payload.return.points}
            baselineDate={payload.return.baselineDate}
            vaultResults={payload.highlights?.vaultResults}
            unit="index"
            interactive
            breakdown={breakdown}
            showBreakdown={card.id === 'return-breakdown'}
          />
        ) : view === 'balance' ? (
          <PerformanceTimeline
            revealRef={revealRef}
            points={card.chart?.map(({ label, ...point }) => ({ date: label, ...point })) ?? []}
            interactive
            flowDays={payload.activity.portfolioFlowDays}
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
