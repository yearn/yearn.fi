'use client'
import { AnimatedReturn } from '@wrapped/components/AnimatedReturn'
import { GovernanceSlide } from '@wrapped/components/GovernanceSlide'
import { LoyaltySlide } from '@wrapped/components/LoyaltySlide'
import { MoneyConfetti } from '@wrapped/components/MoneyConfetti'
import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { RhythmSlide } from '@wrapped/components/RhythmSlide'
import { SummarySlide } from '@wrapped/components/SummarySlide'
import { VaultMarquee } from '@wrapped/components/VaultMarquee'
import { VaultResultSlide } from '@wrapped/components/VaultResultSlide'
import { track } from '@wrapped/lib/analytics'
import type { TCard, TDeck } from '@wrapped/lib/cards'
import { personaArt } from '@wrapped/lib/persona'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TWrapped } from '@yearn/wrapped-contract'
import Image from 'next/image'
import { useState } from 'react'

export function StoryVisualSlide({
  card,
  deck,
  payload,
  vaultData,
  isDemo,
  byVault,
  onToggle
}: {
  card: TCard
  deck: TDeck
  payload: TWrapped
  vaultData?: TStoryVaultData
  isDemo: boolean
  byVault: boolean
  onToggle: () => void
}) {
  const [confetti, setConfetti] = useState(true)
  const id = card.id
  if (id.startsWith('governance-') && payload.highlights?.governance)
    return (
      <GovernanceSlide card={card} data={payload.highlights.governance} bundle={(payload.addresses?.length ?? 0) > 1} />
    )
  return (
    <>
      <header className="recap-heading">
        <h1>
          {id === 'earned' ? (
            <>
              You earned <AnimatedReturn value={card.usd!} />
            </>
          ) : (
            card.title
          )}
        </h1>
        {card.line && (
          <p>
            {id === 'rhythm' && deck.hour != null && <span aria-hidden="true">◷ </span>}
            {card.line}
          </p>
        )}
      </header>
      {id === 'vaults' && (
        <div className="screen-content" data-view="vaults">
          <VaultMarquee
            payload={payload}
            preparedIdentities={vaultData?.identities}
            performance={vaultData?.performance}
            isDemo={isDemo}
            showHeading={false}
          />
        </div>
      )}
      {id === 'earned' && confetti && <MoneyConfetti onComplete={setConfetti} />}
      {id === 'growth' && deck.breakdown && (
        <div className="growth-visual">
          <button type="button" className="recap-toggle" aria-pressed={byVault} onClick={onToggle}>
            By vault
          </button>
          <PerformanceTimeline
            points={deck.breakdown.totalPoints}
            vaultMetric="earnings"
            interactive
            breakdown={deck.breakdown}
            showBreakdown={byVault}
          />
        </div>
      )}
      {id === 'mvp' && <VaultResultSlide card={card} vaultData={vaultData} />}
      {id === 'loyalty' && <LoyaltySlide days={deck.hold} period={deck.days} />}
      {id === 'rhythm' && <RhythmSlide monthly={payload.activity.monthly} />}
      {id === 'persona' && (
        <>
          <Image
            className="persona-art"
            src={personaArt(deck.persona.name)}
            alt=""
            width={360}
            height={360}
            loading="eager"
          />
          <div className="trait-chips">
            {deck.persona.traits.map((trait) => (
              <span key={trait}>{trait}</span>
            ))}
          </div>
        </>
      )}
      {id === 'summary' && (
        <>
          <SummarySlide facts={card.facts ?? []} />
          <a
            className="recap-cta"
            href="https://yearn.fi"
            onClick={() => track('cta_clicked', { card: id, action: 'yearn' })}
          >
            Explore Yearn vaults →
          </a>
        </>
      )}
      <div className="recap-caption">
        {id === 'persona' && deck.goTo && <span>Go-to vault · {deck.goTo}</span>}
        {deck.partial && deck.range}
        {card.note && (
          <details className="coverage">
            <summary aria-label="Data coverage">ⓘ</summary>
            <p>{card.note}</p>
          </details>
        )}
      </div>
    </>
  )
}
