import { useEffect, useState } from 'react'

export function LoyaltySlide({ days, period }: { days: number; period?: number }) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 900))
      setProgress(1 - (1 - t) ** 2)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [days, period])
  const elapsedHold = Math.min(days, period ?? days) * progress
  return (
    <div
      className="loyalty-ring"
      role="img"
      aria-label={period ? `${days} of ${period} days` : `${days} consecutive days`}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="var(--color-surface)"
          stroke={period ? 'var(--color-border)' : 'var(--color-primary)'}
          strokeWidth="6"
        />
        {period && (
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="var(--color-primary)"
            strokeWidth="6"
            pathLength={period}
            strokeDasharray={`${elapsedHold} ${period - elapsedHold}`}
            transform="rotate(-90 50 50)"
          />
        )}
      </svg>
      <div>
        <strong>{Math.floor(days * progress).toLocaleString('en-US')}</strong>
        <span>{period ? `of ${period} days elapsed` : 'consecutive days'}</span>
      </div>
    </div>
  )
}
