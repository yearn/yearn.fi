export function LoyaltySlide({ days, period }: { days: number; period: number }) {
  const percent = Math.min(100, (days / period) * 100)
  return (
    <div className="loyalty-ring" role="img" aria-label={days + ' of ' + period + ' days'}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <circle cx="50" cy="50" r="46" fill="var(--color-surface)" stroke="var(--color-border)" strokeWidth="6" />
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth="6"
          pathLength="100"
          strokeDasharray={`${percent} 100`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div>
        <strong>{days}</strong>
        <span>days together</span>
      </div>
    </div>
  )
}
