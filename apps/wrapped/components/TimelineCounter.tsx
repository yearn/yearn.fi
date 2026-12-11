'use client'

import { dollars } from '@wrapped/lib/highlights'
import { formatApyDisplay } from '@yearn/wrapped-contract/format-apy'
import { type RefObject, useEffect, useState } from 'react'

const returnFormatter = new Intl.NumberFormat('en', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero'
})
export function TimelineCounter({
  value,
  unit,
  revealRef
}: {
  value: number | null
  unit: 'usd' | 'percent' | 'apy'
  revealRef: RefObject<SVGRectElement | null>
}) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const animation = revealRef.current?.getAnimations()[0]
    if (!animation || value === null || value === 0) {
      setProgress(1)
      return
    }
    let frame = 0
    const tick = () => {
      const progress = animation.effect?.getComputedTiming().progress ?? 1
      setProgress(progress)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [revealRef, value])

  if (value === null) return 'Unavailable'
  const format =
    unit === 'usd'
      ? dollars
      : unit === 'apy'
        ? (pct: number) => formatApyDisplay(pct / 100)
        : (pct: number) => `${returnFormatter.format(pct)}%`
  return (
    <span className="portfolio-return-value">
      <span className="sr-only">{format(value)}</span>
      <span className="portfolio-return-size" aria-hidden="true">
        {format(value)}
      </span>
      <span className="portfolio-return-number" aria-hidden="true">
        {format(value * progress)}
      </span>
    </span>
  )
}
