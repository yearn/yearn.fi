import { defaultRecapHero, getRecapPosterStats, RecapPoster } from '@wrapped/components/RecapPoster'
import { buildCards, shortAddress } from '@wrapped/lib/cards'
import type { TSharedRecap } from '@wrapped/lib/recapShare'
import { shareStats } from '@wrapped/lib/shareStats'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import type { TWrapped } from '@yearn/wrapped-contract'
import Link from 'next/link'

export function SharedProfileLoading() {
  return (
    <main className="shared-profile">
      <p role="status">Loading recap…</p>
    </main>
  )
}

export function SharedRecapPage({ card }: { card: TSharedRecap | null }) {
  const personality = card?.persona
    ? { id: 'personality', label: card.persona.line, value: card.persona.name }
    : undefined
  return (
    <main className="shared-profile">
      {card ? (
        <RecapPoster
          summary={{ title: 'yearn wrapped', note: card.year }}
          format="standard"
          persona={card.persona}
          walletLabel={card.walletLabel}
          hero={card.hero}
          secondaryPersona={card.sideStats ? personality : undefined}
          selected={card.selected}
          sideStats={card.sideStats}
          label="Shared Yearn Wrapped card"
        />
      ) : (
        <p>This recap card couldn’t be opened.</p>
      )}
      <Link className="primary shared-profile-story" href="/">
        View your own vault story
      </Link>
    </main>
  )
}

export function SharedProfile({
  payload,
  vaultData,
  name,
  isDemo
}: {
  payload: TWrapped
  vaultData?: TStoryVaultData
  name?: string
  isDemo: boolean
}) {
  const cards = buildCards(
    payload,
    name,
    payload.activity.localHours,
    vaultData?.performance.balance,
    vaultData?.identities,
    vaultData?.snapshotStory,
    vaultData?.bundleFacts
  )
  const summary = cards.find(({ id }) => id === 'summary')
  const persona = summary?.summaryPersona
  const stats = shareStats(cards, payload, vaultData?.identities, isDemo, Infinity)
  return (
    <SharedRecapPage
      card={{
        year: String(payload.period.year),
        persona,
        walletLabel:
          name?.trim() ||
          (isDemo ? 'Demo wallet' : payload.addresses?.length ? 'Wallet bundle' : shortAddress(payload.address)),
        hero: persona ? { id: 'personality', label: persona.line, value: persona.name } : undefined,
        selected: getRecapPosterStats(stats, [defaultRecapHero, 'vault-earnings', 'vaults-held'], 3),
        sideStats: false
      }}
    />
  )
}
