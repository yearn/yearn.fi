'use client'

import { useEffect, useState } from 'react'

const returnFormatter = new Intl.NumberFormat('en', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero'
})
const formatReturn = (value: number | null) => (value === null ? 'Unavailable' : `${returnFormatter.format(value)}%`)

export function AnimatedReturn({ value }: { value: number | null }) {
  const [displayed, setDisplayed] = useState(0)
  // A browser animation frame drives the counter and is cancelled when the slide unmounts.
  useEffect(() => {
    if (value === null) return
    if (window.matchMedia('(width > 600px) and (prefers-reduced-motion: reduce)').matches) {
      setDisplayed(value)
      return
    }
    const start = performance.now()
    const animation = { frame: 0 }
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 1100))
      setDisplayed(progress === 1 ? value : value * (1 - (1 - progress) ** 3))
      if (progress < 1) animation.frame = requestAnimationFrame(tick)
    }
    animation.frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animation.frame)
  }, [value])
  return (
    <span className="portfolio-return-value" aria-label={formatReturn(value)}>
      <span className="portfolio-return-size" aria-hidden="true">
        {formatReturn(value)}
      </span>
      <span className="portfolio-return-number" aria-hidden="true">
        {formatReturn(value === null ? null : displayed)}
      </span>
    </span>
  )
}
