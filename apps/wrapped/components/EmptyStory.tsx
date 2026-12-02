import { track } from '@wrapped/lib/analytics'
import { dateRange, type TCard } from '@wrapped/lib/cards'
import { featuredVault } from '@wrapped/lib/featuredVault'
import Link from 'next/link'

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
