'use client'

import { activityAxisMax, activityTypes } from '@wrapped/lib/monthlyActivity'
import type { TActivityCounts } from '@yearn/wrapped-contract'
import { useId, useState } from 'react'

type TActivityBar = {
  key: string
  label: string
  description: string
  count: number
  byType?: TActivityCounts
}

type TActivityDetail = {
  period: string
  coverage?: string
  stats: Array<{ label: string; value: string; color?: string; context?: string; unavailable?: boolean }>
}

export function ActivityBarChart({
  bars,
  label,
  caption,
  basis,
  details,
  frequency = 'monthly',
  showBreakdown = false
}: {
  bars: TActivityBar[]
  label: string
  caption: string
  basis?: string
  details: (active: number | null) => TActivityDetail
  frequency?: 'monthly' | 'hourly'
  showBreakdown?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const [active, setActive] = useState<number | null>(null)
  const max = activityAxisMax(bars)
  const detail = details(active)
  return (
    <figure
      className="monthly-activity-chart"
      data-breakdown={showBreakdown}
      aria-label={label}
      data-frequency={frequency}
      style={{ '--month-count': bars.length } as React.CSSProperties}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch') setActive(null)
      }}
    >
      <figcaption className="monthly-chart-heading">
        <span>{caption}</span>
        {basis && <span>{basis}</span>}
      </figcaption>
      <div className="monthly-chart-body">
        <div className="monthly-y-axis" aria-hidden="true">
          {[max, max / 2, 0].map((tick, i) => (
            <span key={tick} style={{ top: `${i * 50}%` }}>
              {tick}
            </span>
          ))}
        </div>
        <div className="monthly-chart-columns">
          <div className="monthly-grid" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <div className="monthly-bars">
            {bars.map((bar, index) => (
              <button
                type="button"
                className={`monthly-month${active === index ? ' is-active' : ''}`}
                key={bar.key}
                aria-label={bar.description}
                aria-describedby={active === index ? `${id}-details` : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType !== 'touch') setActive(index)
                }}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(index)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    setActive(null)
                  }
                }}
              >
                <span className="monthly-bar-slot">
                  <span
                    className={`monthly-bar-fill${bar.count === 0 ? ' is-zero' : ''}`}
                    style={{ height: `${(bar.count / max) * 100}%`, '--month-index': index } as React.CSSProperties}
                    aria-hidden="true"
                  >
                    {bar.byType && bar.count > 0 && (
                      <span className="monthly-bar-types">
                        {activityTypes.map(({ key, color }) => (
                          <span
                            key={key}
                            data-activity-type={key}
                            style={{ flex: bar.byType?.[key], backgroundColor: color }}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                </span>
                <span className="monthly-month-label">{bar.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="monthly-activity-details" id={`${id}-details`}>
        <div className="monthly-detail-period">
          <strong>{detail.period}</strong>
          {detail.coverage && <small>{detail.coverage}</small>}
        </div>
        <dl className="monthly-detail-stats">
          {detail.stats.map(({ label, color, value, context, unavailable }) => (
            <div key={label}>
              <dt>
                {color && <i aria-hidden="true" style={{ backgroundColor: color }} />}
                <span>{label}</span>
              </dt>
              <dd aria-label={unavailable ? 'Unavailable' : undefined}>
                {value}
                {context && <small className="activity-value-context"> {context}</small>}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </figure>
  )
}
