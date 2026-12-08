'use client'

import type { TWalletPersona } from '@wrapped/lib/persona'
import Image from 'next/image'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export function PersonaSlide({ title, traits }: { title: string; traits: [TWalletPersona, ...TWalletPersona[]] }) {
  const [selectedName, setSelectedName] = useState<TWalletPersona['name']>()
  const rail = useRef<HTMLElement>(null)
  const [primary, ...secondary] = traits
  const selected = traits.find(({ name }) => name === selectedName) ?? primary
  const choices = secondary.map((trait) => (trait === selected ? primary : trait))
  const transitionName = (trait: TWalletPersona) => `persona-trait-${traits.indexOf(trait)}`

  const select = (trait: TWalletPersona, slot: number) => {
    const update = () => {
      flushSync(() => setSelectedName(trait.name))
      rail.current?.querySelectorAll('button')[slot]?.focus({ preventScroll: true })
    }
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
          <div className="persona-poster" style={{ viewTransitionName: transitionName(selected) }} aria-live="polite">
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
              <p className="persona-poster-rank">{selected === primary ? 'Primary' : 'Secondary'}</p>
              <h2>{selected.name}</h2>
              <p>{selected.line}</p>
              <p className="persona-poster-reason">{selected.reason}</p>
            </div>
          </div>
          {choices.length > 0 && (
            <nav className="persona-rail" ref={rail} aria-label="Other vault personality traits">
              {choices.map((trait, slot) => (
                <button
                  className="persona-mini"
                  type="button"
                  key={trait.name}
                  aria-label={`Show ${trait.name}${trait === primary ? ' (primary)' : ''}`}
                  title={trait.name}
                  data-primary={trait === primary || undefined}
                  style={{ viewTransitionName: transitionName(trait) }}
                  onClick={() => select(trait, slot)}
                >
                  <Image src={trait.art} alt="" width={1200} height={1500} unoptimized />
                </button>
              ))}
            </nav>
          )}
        </div>
      </div>
    </>
  )
}
