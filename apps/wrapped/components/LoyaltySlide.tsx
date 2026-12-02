export function LoyaltySlide({ days, period }: { days: number; period: number }) {
  return (
    <div
      className="loyalty-ring"
      style={{ '--arc': Math.min(1, days / period) * 360 + 'deg' } as React.CSSProperties}
      role="img"
      aria-label={days + ' of ' + period + ' days'}
    >
      <div>
        <strong>{days}</strong>
        <span>days together</span>
      </div>
    </div>
  )
}
