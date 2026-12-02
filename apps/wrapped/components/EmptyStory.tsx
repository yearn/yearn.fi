import { track } from '@wrapped/lib/analytics'
import { dateRange, type TCard, type TDeck } from '@wrapped/lib/cards'
import { featuredVault } from '@wrapped/lib/featuredVault'
import Link from 'next/link'

const cards: TCard[] = [
  { id: 'empty', title: 'No Yearn moves in 2026', line: 'Your next chapter starts here.' },
  {
    id: 'missed',
    title: 'Here’s what you missed',
    line:
      featuredVault.name +
      ' earned ' +
      featuredVault.returnPct.toFixed(2) +
      '% over the period (' +
      featuredVault.apyPct.toFixed(2) +
      '% annualized).'
  },
  { id: 'start', title: 'Start your 2027 story', line: 'Find a vault for your next chapter.' }
]
export const emptyDeck: TDeck = {
  cards,
  breakdown: null,
  persona: { name: 'Yearn Explorer', traits: [] },
  longest: undefined,
  goTo: undefined,
  hold: 0,
  days: 0,
  winner: undefined,
  range: dateRange(featuredVault.end),
  usd: undefined,
  pct: null,
  vaults: 0,
  chains: 0,
  holding: 0,
  month: undefined,
  hour: null,
  moves: 0,
  partial: true,
  end: featuredVault.end
}
export function EmptyStory({ card, clear, onAddress }: { card: TCard; clear: () => void; onAddress: React.ReactNode }) {
  return (
    <>
      <header className="recap-heading">
        <h1>{card.title}</h1>
        <p>{card.line}</p>
      </header>
      {card.id === 'missed' && (
        <>
          <p>Vault’s past return · {dateRange(featuredVault.end)}, 2026</p>
          <a
            className="recap-cta"
            href={featuredVault.url}
            onClick={() => track('cta_clicked', { card: card.id, action: 'featured', kind: 'empty' })}
          >
            Explore {featuredVault.name} →
          </a>
        </>
      )}
      {card.id === 'start' && (
        <>
          <a
            className="recap-cta"
            href="https://yearn.fi"
            onClick={() => track('cta_clicked', { card: card.id, kind: 'empty', action: 'yearn' })}
          >
            Go to yearn.fi →
          </a>
          <Link
            href="/?demo=1"
            onClick={() => {
              clear()
              track('cta_clicked', { card: card.id, action: 'demo', kind: 'empty' })
            }}
          >
            See the demo
          </Link>
          <div className="entry-panel">{onAddress}</div>
        </>
      )}
    </>
  )
}
