'use client'

import { MoneyConfetti } from '@wrapped/components/MoneyConfetti'
import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import type { TCard } from '@wrapped/lib/cards'
import { dollars } from '@wrapped/lib/highlights'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import { useEffect, useState } from 'react'

function EarningsReveal({ card }: { card: TCard }) {
  const amount = card.earningsUsd
  const [count, setCount] = useState(0)
  const [celebrating, setCelebrating] = useState(false)
  useEffect(() => {
    if (amount === undefined || amount === 0) return
    const target = Math.abs(amount)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCount(target)
      return
    }
    const start = performance.now()
    const animate = (now: number) => {
      const progress = Math.min(1, (now - start) / 1350)
      setCount(target * (1 - (1 - progress) ** 2))
      if (progress < 1) frame = requestAnimationFrame(animate)
      else if (amount > 0) setCelebrating(true)
    }
    let frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [amount])
  return (
    <div className="vault-earnings-reveal">
      {amount === undefined ? (
        <p>{card.line}</p>
      ) : (
        <div className="vault-earnings-copy">
          <span className="sr-only">{dollars(Math.abs(amount))}</span>
          <strong aria-hidden="true" className="vault-earnings-counter">
            {dollars(count)}
          </strong>
          <p>{amount < 0 ? 'this year' : 'this year from your vaults'}</p>
        </div>
      )}
      {celebrating && <MoneyConfetti onComplete={setCelebrating} />}
    </div>
  )
}

export function VaultResultSlide({ card, vaultData }: { card: TCard; vaultData?: TStoryVaultData }) {
  const result = card.resultVault
  const vault =
    result &&
    (vaultData?.identities.find(
      ({ chainId, address }) => chainId === result.chainId && address.toLowerCase() === result.address.toLowerCase()
    ) ??
      vaultIdentity(result, null))
  const isPps = card.id === 'best-pps'
  return (
    <>
      <header className="story-visual-title">
        <h1>{card.title}</h1>
      </header>
      {card.id === 'total-earnings' ? (
        <EarningsReveal card={card} />
      ) : (
        <div className="screen-content vault-result" data-view="brief">
          {vault ? (
            <>
              <div className="vault-result-summary">
                <div className="vault-result-identity">
                  <VaultAssetLogo vault={vault} images={vaultData?.images} />
                  <strong>{vault.name}</strong>
                </div>
                <div className="vault-result-metric">
                  <strong>{card.value}</strong>
                  <span>{isPps ? 'Price per share growth while held' : 'Vault yield in USD this year'}</span>
                </div>
              </div>
              <PerformanceTimeline
                points={card.chart?.map(({ label, value }) => ({ date: label, value })) ?? []}
                unit={isPps ? 'index' : 'usd'}
                interactive
                vaultMetric={isPps ? 'pps' : 'earnings'}
              />
              {card.note && <p className="vault-result-note">{card.note}</p>}
            </>
          ) : (
            <p className="vault-result-empty">{card.line}</p>
          )}
        </div>
      )}
    </>
  )
}
