'use client'

import { ChartLegend } from '@wrapped/components/ChartLegend'
import { pct } from '@wrapped/lib/cards'
import { dollars } from '@wrapped/lib/highlights'
import { type TTimelinePoint, timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { contributionArea, formatStackValue, type TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { type KeyboardEvent, type PointerEvent, useId, useMemo, useState } from 'react'

export function PerformanceTimeline({
  points,
  unit = 'usd',
  tokenSymbol,
  interactive = false,
  vaultMetric,
  breakdown = null,
  showBreakdown = false
}: {
  points: TTimelinePoint[]
  unit?: 'usd' | 'index'
  tokenSymbol?: string
  interactive?: boolean
  vaultMetric?: 'pps' | 'earnings'
  breakdown?: TStackedTimeline | null
  showBreakdown?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const [active, setActive] = useState<number | null>(null)
  const [hoveredBand, setHoveredBand] = useState<string | null>(null)
  const [selectedBand, setSelectedBand] = useState<string | null>(null)
  const highlightedBand = showBreakdown ? (hoveredBand ?? selectedBand) : null
  const inspectDates = interactive && !showBreakdown && vaultMetric !== 'pps'
  const dateIndex = inspectDates ? active : null
  const bandInteractions = (key: string) => ({
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') setHoveredBand(key)
    },
    onPointerLeave: () => setHoveredBand(null),
    onClick: () => setSelectedBand((current) => (current === key ? null : key))
  })
  const geometry = useMemo(() => {
    const values = points.flatMap(({ value }) => (value === null ? [] : [value]))
    const domain: [number, number] | undefined =
      breakdown?.domain ??
      (interactive && unit === 'usd' ? [Math.min(0, ...values), Math.max(0, ...values)] : undefined)
    return timelineGeometry(points, domain)
  }, [points, breakdown, interactive, unit])
  const bands = useMemo(
    () =>
      breakdown?.series.map((series) => ({
        ...series,
        path: contributionArea(breakdown.data, series.key, breakdown.domain)
      })),
    [breakdown]
  )
  const format = (value: number | null | undefined) =>
    value == null
      ? 'Unavailable'
      : tokenSymbol
        ? new Intl.NumberFormat('en', { maximumSignificantDigits: 6 }).format(value) + ' ' + tokenSymbol
        : unit === 'usd'
          ? dollars(value)
          : pct(value - 100)
  const endpoint = (point: TTimelinePoint | undefined) =>
    `${format(point?.value)}${point?.coverage === 'partial' && point?.value != null ? ' (partial)' : ''}`
  const inspectPointerDate = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    if (position.x < 15 || position.x > 585 || position.y < 20 || position.y > 150) {
      if (event.pointerType === 'mouse') setActive(null)
      return
    }
    const index = Math.max(0, Math.min(points.length - 1, Math.round(((position.x - 15) / 570) * (points.length - 1))))
    setActive(points[index]?.value === null ? null : index)
  }
  const point = dateIndex === null ? null : points[dateIndex]
  const coordinate = dateIndex === null ? null : geometry.coordinates[dateIndex]
  const closingBreakdown = breakdown?.data.at(-1)
  const endpoints = [
    { label: 'Start', point: points[0] },
    { label: 'End', point: points.at(-1) }
  ]
  const finiteIndexes = points.flatMap((p, i) => (p.value === null ? [] : [i]))
  const inspectKeyboardDate = (event: KeyboardEvent<SVGSVGElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      setActive(null)
      return
    }
    const position = active === null ? finiteIndexes.length - 1 : finiteIndexes.indexOf(active)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? finiteIndexes.length - 1
          : Math.max(0, Math.min(finiteIndexes.length - 1, position + (event.key === 'ArrowLeft' ? -1 : 1)))
    setActive(finiteIndexes[next]!)
  }
  if (finiteIndexes.length < (tokenSymbol ? 1 : 2)) return null
  return (
    <div
      className={`screen-lines performance-timeline${interactive ? ' timeline-polished' : ''}`}
      data-breakdown={showBreakdown}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setActive(null)
          setHoveredBand(null)
        }
      }}
      style={
        {
          '--timeline-position': `${dateIndex === null ? 50 : (dateIndex / Math.max(1, points.length - 1)) * 100}%`
        } as React.CSSProperties
      }
    >
      <svg
        viewBox={interactive ? '15 20 570 130' : '0 0 600 190'}
        preserveAspectRatio={interactive ? 'none' : 'xMidYMid meet'}
        role="img"
        aria-label={
          tokenSymbol
            ? tokenSymbol + ' balance over time. Hover or tap to inspect balances. Use arrow keys when focused.'
            : vaultMetric === 'pps'
              ? 'Vault growth while you held it'
              : showBreakdown
                ? 'Cumulative earnings by vault in USD. Select a band to inspect its contribution.'
                : 'Cumulative vault earnings in USD. Hover or tap to inspect earnings. Use arrow keys when focused.'
        }
        tabIndex={inspectDates ? 0 : undefined}
        aria-describedby={showBreakdown ? `${id}-breakdown` : point ? `${id}-tooltip` : undefined}
        onPointerMove={inspectDates ? inspectPointerDate : undefined}
        onPointerDown={inspectDates ? inspectPointerDate : undefined}
        onFocus={inspectDates ? () => setActive((current) => current ?? finiteIndexes.at(-1)!) : undefined}
        onBlur={inspectDates ? () => setActive(null) : undefined}
        onKeyDown={inspectDates ? inspectKeyboardDate : undefined}
      >
        <defs>
          <linearGradient id={`${id}-area`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="5%" stopColor="var(--timeline-blue)" stopOpacity={0.5} />
            <stop offset="95%" stopColor="var(--timeline-blue)" stopOpacity={0} />
          </linearGradient>
          {interactive && (
            <clipPath id={`${id}-reveal`} clipPathUnits="userSpaceOnUse">
              <rect className="timeline-reveal" x="14" y="18" width="572" height="134" />
            </clipPath>
          )}
        </defs>
        <g clipPath={interactive ? `url(#${id}-reveal)` : undefined}>
          {bands && (
            <g className="timeline-vault-bands" pointerEvents="none">
              {bands.map((band) => (
                <path
                  key={band.key}
                  data-highlight={highlightedBand === null ? undefined : band.key === highlightedBand}
                  d={band.path}
                  fill={band.color}
                  fillOpacity="0.3"
                  stroke={band.color}
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents={showBreakdown ? 'visibleFill' : 'none'}
                  {...bandInteractions(band.key)}
                />
              ))}
            </g>
          )}
          <path className="timeline-area" d={geometry.area} fill={`url(#${id}-area)`} pointerEvents="none" />
          <path
            className="timeline-line"
            d={geometry.line}
            fill="none"
            stroke="var(--timeline-blue)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        </g>
        {coordinate?.y != null && (
          <g pointerEvents="none">
            <path d={`M${coordinate.x},20V150`} stroke="var(--timeline-blue)" opacity=".3" strokeDasharray="3 4" />
            {/* Round caps with non-scaling strokes keep the marker round in a stretched SVG. */}
            <path
              d={`M${coordinate.x},${coordinate.y}h0`}
              stroke="var(--color-surface)"
              strokeWidth="12"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              className="timeline-marker"
              d={`M${coordinate.x},${coordinate.y}h0`}
              stroke="var(--timeline-blue)"
              strokeWidth="8"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
        {!interactive && (
          <g>
            <text x="15" y="13">
              Start · {endpoint(points[0])}
            </text>
            <text x="585" y="13" textAnchor="end">
              End · {endpoint(points.at(-1))}
            </text>
            <text x="15" y="180">
              {points[0]?.date}
            </text>
            <text x="585" y="180" textAnchor="end">
              {points.at(-1)?.date}
            </text>
          </g>
        )}
      </svg>
      {interactive && (
        <div className="timeline-dates">
          <time dateTime={points[0]?.date}>{points[0]?.date}</time>
          <time dateTime={points.at(-1)?.date}>{points.at(-1)?.date}</time>
        </div>
      )}
      {point && (
        <div className="timeline-tooltip" id={`${id}-tooltip`} role="tooltip">
          <time dateTime={point.date}>{point.date} · UTC</time>
          <div>
            <span>
              {tokenSymbol ? 'Balance' : point.coverage === 'partial' ? 'Partial earnings to date' : 'Earnings to date'}
            </span>
            <strong>{format(point.value)}</strong>
          </div>
        </div>
      )}
      {interactive && (
        <div className="monthly-activity-details timeline-data">
          <div className="timeline-data-panel" inert={showBreakdown} aria-hidden={showBreakdown}>
            <div className="monthly-detail-period">
              <strong>{tokenSymbol ? tokenSymbol + ' balance' : 'Cumulative earnings (USD)'}</strong>
            </div>
            <dl className="monthly-detail-stats">
              {endpoints.map(({ label, point }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{endpoint(point)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div
            className="timeline-data-panel timeline-vault-legend"
            id={`${id}-breakdown`}
            inert={!showBreakdown}
            aria-hidden={!showBreakdown}
          >
            <ChartLegend
              key={String(showBreakdown)}
              items={breakdown?.series ?? []}
              heading={
                <div className="monthly-detail-period">
                  <strong>Earnings by vault</strong>
                </div>
              }
              renderItems={(entries) =>
                entries.length ? (
                  <ul className="chart-legend-items">
                    {entries.map(({ key, label, color, partialAtClose }) => (
                      <li key={key}>
                        <button
                          type="button"
                          title={label}
                          aria-pressed={selectedBand === key}
                          data-highlighted={highlightedBand === key}
                          {...bandInteractions(key)}
                        >
                          <span className="timeline-vault-name">
                            <i aria-hidden="true" style={{ backgroundColor: color }} />
                            <span>{label}</span>
                          </span>
                          <span className="timeline-vault-value">
                            {formatStackValue(closingBreakdown?.[key], unit, partialAtClose)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="timeline-no-vault-data">No vault earnings to show.</p>
                )
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}
