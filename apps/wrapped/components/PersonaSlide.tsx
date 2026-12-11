'use client'

import type { TWalletPersona } from '@wrapped/lib/persona'
import Image from 'next/image'
import { useState } from 'react'
import { flushSync } from 'react-dom'

export function PersonaSlide({ title, traits }: { title: string; traits: [TWalletPersona, ...TWalletPersona[]] }) {
  const [selectedName, setSelectedName] = useState<TWalletPersona['name']>()
  const [primary, ...secondary] = traits
  const selected = traits.find(({ name }) => name === selectedName) ?? primary
  const hasSecondary = secondary.length > 0

  const select = (trait: TWalletPersona) => {
    if (trait === selected) return
    const update = () => flushSync(() => setSelectedName(trait.name))
    if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.startViewTransition(update)
    } else {
      update()
    }
  }

  return (
    <>
      <header className="story-visual-title">
        <h1>{title}</h1>
      </header>
      <div className="persona-stage">
        <div className="persona-deck">
          <div className="persona-poster" aria-live="polite">
            <Image className="persona-poster-art" src={selected.art} alt="" width={1200} height={1500} unoptimized />
            <Image
              className="persona-poster-brand"
              src="/yearn-wrapped-lockup.svg"
              alt="Yearn Wrapped"
              width={828}
              height={107}
              unoptimized
            />
            <div className="persona-poster-copy">
              {!hasSecondary && <p className="persona-poster-rank">Primary</p>}
              <h2>{selected.name}</h2>
              <p>{selected.line}</p>
              <p className="persona-poster-reason">{selected.reason}</p>
            </div>
          </div>
          {hasSecondary && (
            <nav className="persona-picker" aria-label="Vault personalities">
              <p className="persona-rail-label">Primary</p>
              <button
                className="persona-mini"
                type="button"
                aria-label="Primary"
                aria-pressed={selected === primary}
                onClick={() => select(primary)}
              >
                <Image src={primary.art} alt="" width={1200} height={1500} unoptimized />
              </button>
              <p className="persona-rail-label">Secondary</p>
              <div className="persona-rail">
                {secondary.map((trait) => (
                  <button
                    className="persona-mini"
                    type="button"
                    key={trait.name}
                    aria-label={`Show ${trait.name}`}
                    aria-pressed={trait === selected}
                    title={trait.name}
                    onClick={() => select(trait)}
                  >
                    <Image src={trait.art} alt="" width={1200} height={1500} unoptimized />
                  </button>
                ))}
              </div>
            </nav>
          )}
        </div>
      </div>
    </>
  )
}
