import { signedPct } from '@wrapped/lib/performanceMockups'

type TMetric = { label: string; value: string }
export function Stats({ items }: { items: TMetric[] }) {
  return (
    <div className="screen-stats">
      {items.map((i) => (
        <div key={i.label}>
          <strong>{i.value}</strong>
          <span>{i.label}</span>
        </div>
      ))}
    </div>
  )
}
export function Hero({ value, label, heading = false }: { value: string; label: string; heading?: boolean }) {
  return (
    <div className="screen-hero" role={heading ? 'heading' : undefined} aria-level={heading ? 1 : undefined}>
      <strong>{value}</strong>
      <p>{label}</p>
    </div>
  )
}
export function Note({ children }: { children: React.ReactNode }) {
  return <p className="screen-note">{children}</p>
}
export function Lines({
  series,
  labels = ['Jan', 'Nov'],
  legend
}: {
  series: number[][]
  labels?: string[]
  legend?: string[]
}) {
  const values = series.flat()
  const min = Math.min(0, ...values)
  const max = Math.max(1, ...values)
  const y = (v: number) => 150 - ((v - min) / (max - min)) * 125
  return (
    <div className="screen-lines">
      <svg viewBox="0 0 600 185" role="img" aria-label={legend?.join(' versus ') ?? 'Performance over time'}>
        <path d={`M15 ${y(0)}H585`} stroke="currentColor" opacity=".15" />
        {series.map((s, j) => (
          <path
            key={legend?.[j] ?? (j ? 'comparison' : 'portfolio')}
            d={s.map((v, i) => `${i ? 'L' : 'M'}${15 + (i / Math.max(1, s.length - 1)) * 570},${y(v)}`).join(' ')}
            fill="none"
            stroke={j ? 'var(--screen-secondary)' : 'var(--color-primary)'}
            strokeWidth="3"
            strokeDasharray={j ? '7 5' : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <text x="15" y="178">
          {labels[0]}
        </text>
        <text x="585" y="178" textAnchor="end">
          {labels[1]}
        </text>
        <text x="15" y="13">
          {signedPct(max)}
        </text>
        <text x="585" y="13" textAnchor="end">
          {signedPct(min)}
        </text>
      </svg>
      {legend && (
        <div className="screen-legend">
          {legend.map((s, i) => (
            <span key={s}>
              <i style={{ background: i ? 'var(--screen-secondary)' : 'var(--color-primary)' }} />
              {s}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
export function Rows({
  items
}: {
  items: Array<{ label: string; value: string; sub?: string; fraction?: number; negative?: boolean; id?: string }>
}) {
  return (
    <div className="screen-rows">
      {items.map((r) => (
        <div key={r.id ?? r.label}>
          <span>
            <b>{r.label}</b>
            {r.sub && <small>{r.sub}</small>}
          </span>
          {r.fraction !== undefined && (
            <div className="screen-track">
              <i
                style={{
                  width: `${Math.max(2, Math.min(100, r.fraction * 100))}%`,
                  background: r.negative ? 'var(--color-error)' : undefined
                }}
              />
            </div>
          )}
          <strong className={r.negative ? 'screen-negative' : ''}>{r.value}</strong>
        </div>
      ))}
    </div>
  )
}
export function Segments({
  labels,
  active,
  onSelect
}: {
  labels: string[]
  active: number
  onSelect: (i: number) => void
}) {
  return (
    <div className="screen-segments">
      {labels.map((l, i) => (
        <button type="button" key={l} aria-pressed={i === active} onClick={() => onSelect(i)}>
          {l}
        </button>
      ))}
    </div>
  )
}
