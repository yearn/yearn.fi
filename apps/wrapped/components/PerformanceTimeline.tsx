'use client'

import { ChartLegend } from '@wrapped/components/ChartLegend'
import { Note } from '@wrapped/components/ScreenPrimitives'
import { balanceMarkers, flowTypes } from '@wrapped/lib/balanceMarkers'
import { percent } from '@wrapped/lib/experiments'
import { dollars } from '@wrapped/lib/highlights'
import { portfolioGainsAt, type TTimelinePoint, timelineGeometry } from '@wrapped/lib/performanceTimeline'
import { contributionArea, formatStackValue, type TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { vaultsByClosingBalance } from '@wrapped/lib/vaultBalanceBreakdown'
import type { TWrapped } from '@yearn/wrapped-contract'
import { type KeyboardEvent, type PointerEvent, type RefObject, useId, useMemo, useState } from 'react'

export function PerformanceTimeline({
  points,
  unit = 'usd',
  tokenSymbol,
  baselineDate = null,
  vaultResults,
  interactive = false,
  vaultMetric,
  dateLabels,
  breakdown = null,
  flowDays,
  revealRef,
  byChain = false,
  showBreakdown = false
}: {
  points: TTimelinePoint[]
  unit?: 'usd' | 'index'
  tokenSymbol?: string
  vaultResults?: NonNullable<TWrapped['highlights']>['vaultResults']
  baselineDate?: string | null
  interactive?: boolean
  vaultMetric?: 'pps' | 'earnings'
  dateLabels?: [string, string]
  breakdown?: TStackedTimeline | null
  flowDays?: TWrapped['activity']['portfolioFlowDays']
  revealRef?: RefObject<SVGRectElement | null>
  byChain?: boolean
  showBreakdown?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const [active, setActive] = useState<number | null>(null)
  const [hoveredBand, setHoveredBand] = useState<string | null>(null)
  const [selectedBand, setSelectedBand] = useState<string | null>(null)
  const markers = useMemo(() => balanceMarkers(points, flowDays), [points, flowDays])
  const [flowIndex, setFlowIndex] = useState<number | null>(null)
  const flow = flowIndex === null ? undefined : markers[flowIndex]
  const highlightedBand = showBreakdown ? (hoveredBand ?? selectedBand) : null
  const inspectDates = interactive && (!showBreakdown || byChain) && vaultMetric !== 'pps'
  const dateIndex = flow ? flow.pointIndex : inspectDates ? active : null
  const isBalance = unit === 'usd'
  const isEarnings = vaultMetric === 'earnings'
  const isPortfolioReturn = unit === 'index' && !vaultMetric && interactive
  const inspectInFooter = Boolean(flowDays) || isEarnings || isPortfolioReturn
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
        ? `${new Intl.NumberFormat('en', { maximumSignificantDigits: 6 }).format(value)} ${tokenSymbol}`
        : unit === 'usd'
          ? dollars(value)
          : `Index ${value.toFixed(2)}`
  const endpoint = (point: TTimelinePoint | undefined) => format(point?.value)
  const inspectPointerDate = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    setFlowIndex(null)
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    if (position.x < 15 || position.x > 585 || position.y < 20 || position.y > 150) {
      if (event.pointerType === 'mouse') setActive(null)
      return
    }
    const fraction = (position.x - 15) / 570
    const nearest = markers.reduce(
      (best, m, i) => (Math.abs(m.fraction - fraction) < Math.abs(markers[best]!.fraction - fraction) ? i : best),
      0
    )
    if (
      markers[nearest] &&
      Math.abs(markers[nearest].fraction - fraction) * event.currentTarget.getBoundingClientRect().width <= 7
    ) {
      setFlowIndex(nearest)
      setActive(null)
      return
    }
    const index = Math.max(0, Math.min(points.length - 1, Math.round(((position.x - 15) / 570) * (points.length - 1))))
    setActive(points[index]?.value === null ? null : index)
  }
  const point = dateIndex === null ? null : points[dateIndex]
  const selectedDate = flow?.date ?? point?.date
  const coordinate = dateIndex === null ? null : geometry.coordinates[dateIndex]
  const gains = dateIndex === null || unit === 'usd' ? null : portfolioGainsAt(points, dateIndex, baselineDate)
  const history = vaultResults?.earnings.history
  const earningsIndex = point && history ? history.dates.lastIndexOf(point.date) : -1
  const knownEarnings =
    earningsIndex >= 0 ? history?.vaults.flatMap(({ values }) => values[earningsIndex] ?? []) : undefined
  const earningsLabel = knownEarnings?.length
    ? dollars(knownEarnings.reduce((sum, value) => sum + value, 0))
    : 'Unavailable'
  const legendPoint = byChain && dateIndex !== null ? breakdown?.data[dateIndex] : breakdown?.data.at(-1)
  const legendSeries = breakdown && (isBalance ? vaultsByClosingBalance(breakdown) : breakdown.series)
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
      setFlowIndex(null)
      setActive(null)
      return
    }
    if (markers.length) {
      const last = markers.length - 1
      const index =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : Math.max(0, Math.min(last, (flowIndex ?? last) + (event.key === 'ArrowLeft' ? -1 : 1)))
      setFlowIndex(index)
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
  if (finiteIndexes.length < (isBalance ? 1 : 2))
    return (
      <Note>
        {byChain
          ? 'Chain balance history is unavailable.'
          : isEarnings
            ? 'Vault earnings history is unavailable.'
            : showBreakdown
              ? isBalance
                ? 'Vault balances are unavailable.'
                : 'Vault contributions are unavailable.'
              : unit === 'usd'
                ? 'Balance history is unavailable.'
                : 'Not enough complete observations to plot this history.'}
      </Note>
    )
  return (
    <div
      className={`screen-lines performance-timeline${interactive ? ' timeline-polished' : ''}`}
      data-breakdown={showBreakdown}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setActive(null)
          setFlowIndex(null)
          setHoveredBand(null)
        }
      }}
      style={
        {
          '--timeline-position': `${flow ? flow.fraction * 100 : dateIndex === null ? 50 : (dateIndex / Math.max(1, points.length - 1)) * 100}%`
        } as React.CSSProperties
      }
    >
      <svg
        viewBox={interactive ? '15 20 570 130' : '0 0 600 190'}
        preserveAspectRatio={interactive ? 'none' : 'xMidYMid meet'}
        role="img"
        aria-label={
          byChain
            ? 'Vault holdings in USD by chain. Hover, tap or use arrow keys to inspect balances.'
            : flowDays && !showBreakdown
              ? 'Portfolio balance with transaction activity. Hover or tap a line, or use arrow keys to inspect event dates.'
              : tokenSymbol
                ? `${tokenSymbol} balance over time. Hover, tap or use arrow keys to inspect balances.`
                : vaultMetric === 'pps'
                  ? 'Vault price per share rebased to 100, during held periods'
                  : isEarnings
                    ? 'Cumulative vault earnings in USD. Hover or tap to inspect earnings. Use arrow keys when focused.'
                    : interactive
                      ? showBreakdown
                        ? isBalance
                          ? 'Portfolio balance by vault in USD. Hover or tap a band to highlight it. Closing balances are listed below the chart.'
                          : 'Portfolio return by vault. Hover or tap a band to highlight it. Final contributions are listed below the chart.'
                        : unit === 'usd'
                          ? 'Portfolio balance in USD. Hover or tap to inspect balances. Use arrow keys when focused.'
                          : 'Portfolio performance. Hover or tap to inspect returns; use arrow keys when focused.'
                      : unit === 'usd'
                        ? 'Actual settled portfolio value over time'
                        : 'Actual vault performance index during held intervals'
        }
        tabIndex={inspectDates ? 0 : undefined}
        aria-describedby={
          showBreakdown
            ? `${id}-breakdown`
            : inspectInFooter
              ? `${id}-selection`
              : point || flow
                ? `${id}-tooltip`
                : undefined
        }
        onPointerMove={inspectDates ? inspectPointerDate : undefined}
        onPointerDown={inspectDates ? inspectPointerDate : undefined}
        onFocus={inspectDates ? () => setActive((current) => current ?? finiteIndexes.at(-1)!) : undefined}
        onBlur={
          inspectDates
            ? () => {
                setActive(null)
                setFlowIndex(null)
              }
            : undefined
        }
        onKeyDown={inspectDates ? inspectKeyboardDate : undefined}
      >
        <defs>
          <linearGradient id={`${id}-area`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="5%" stopColor="var(--timeline-blue)" stopOpacity={0.5} />
            <stop offset="95%" stopColor="var(--timeline-blue)" stopOpacity={0} />
          </linearGradient>
          {interactive && (
            <clipPath id={`${id}-reveal`} clipPathUnits="userSpaceOnUse">
              <rect ref={revealRef} className="timeline-reveal" x="14" y="18" width="572" height="134" />
            </clipPath>
          )}
        </defs>
        <g clipPath={interactive ? `url(#${id}-reveal)` : undefined}>
          {!showBreakdown &&
            markers.map((m) => (
              <g key={m.date} pointerEvents="none">
                {m.types.map(({ key, color }, index) => (
                  <line
                    key={key}
                    x1={15 + m.fraction * 570}
                    x2={15 + m.fraction * 570}
                    y1={20 + (130 * index) / m.types.length}
                    y2={20 + (130 * (index + 1)) / m.types.length}
                    stroke={color}
                    opacity={flow === m ? 1 : 0.26}
                    strokeWidth={flow === m ? 2 : 1}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            ))}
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
          {[
            { path: geometry.line, partial: false },
            { path: geometry.partialLine, partial: true }
          ].map(({ path, partial }) => (
            <path
              key={partial ? 'partial' : 'complete'}
              className={partial ? 'timeline-line-partial' : 'timeline-line'}
              d={path}
              fill="none"
              stroke="var(--timeline-blue)"
              strokeWidth="2"
              strokeDasharray={partial ? '4 4' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          ))}
        </g>
        {coordinate?.y != null && (
          <g pointerEvents="none">
            {!flow && (
              <path d={`M${coordinate.x},20V150`} stroke="var(--timeline-blue)" opacity=".3" strokeDasharray="3 4" />
            )}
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
              {dateLabels?.[0] ?? points[0]?.date}
            </text>
            <text x="585" y="180" textAnchor="end">
              {dateLabels?.[1] ?? points.at(-1)?.date}
            </text>
          </g>
        )}
      </svg>
      {interactive && (
        <div className="timeline-dates">
          <time dateTime={points[0]?.date}>{dateLabels?.[0] ?? points[0]?.date}</time>
          <time dateTime={points.at(-1)?.date}>{dateLabels?.[1] ?? points.at(-1)?.date}</time>
        </div>
      )}
      {point && !byChain && !inspectInFooter && (
        <div className="timeline-tooltip" id={`${id}-tooltip`} role="tooltip">
          <time dateTime={point.date}>{point.date} · UTC</time>
          <div>
            <span>Balance</span>
            <strong>{format(point.value)}</strong>
          </div>
        </div>
      )}
      {interactive && (
        <div
          className="monthly-activity-details timeline-data"
          data-paired={Boolean(breakdown)}
          data-portfolio-return={isPortfolioReturn || undefined}
        >
          <div className="timeline-data-panel" inert={showBreakdown} aria-hidden={showBreakdown}>
            <div className="monthly-detail-period">
              <strong>
                {isEarnings
                  ? 'Cumulative earnings (USD)'
                  : vaultMetric === 'pps'
                    ? 'Price per share index'
                    : isBalance
                      ? tokenSymbol
                        ? `${tokenSymbol} balance`
                        : 'Portfolio balance'
                      : 'Growth Index'}
              </strong>
              {flowDays && (
                <small className="balance-flow-legend">
                  {markers.length
                    ? flowTypes.map(({ key, label, color }) => (
                        <span key={key} style={{ marginInlineStart: '0.8em' }}>
                          <b style={{ color }}>│</b> {label}
                        </span>
                      ))
                    : 'No balance activity in this chart period'}
                </small>
              )}
            </div>
            {inspectInFooter ? (
              <div className="balance-flow-footer" id={`${id}-selection`}>
                <dl className="monthly-detail-stats balance-flow-values">
                  <div>
                    <dt>Start</dt>
                    <dd>{isPortfolioReturn && points[0]?.value == null ? '0%' : endpoint(points[0])}</dd>
                  </div>
                  <div
                    className="balance-flow-selected"
                    aria-hidden={!selectedDate}
                    style={{ visibility: selectedDate ? 'visible' : 'hidden' }}
                  >
                    <dt>
                      {(isEarnings || isPortfolioReturn) && selectedDate ? (
                        <time dateTime={selectedDate}>{selectedDate} UTC</time>
                      ) : (
                        'Selected'
                      )}
                    </dt>
                    <dd>{gains ? percent(gains.cumulative) : format(point?.value)}</dd>
                    {/* The hidden selection keeps its height so the footer stays in place on hover. */}
                    {isPortfolioReturn && inspectDates && (
                      <dd className="return-selection-earnings">Earnings to date {earningsLabel}</dd>
                    )}
                  </div>
                  <div>
                    <dt>End</dt>
                    <dd>{endpoint(points.at(-1))}</dd>
                  </div>
                </dl>
                {flowDays && (
                  <div className="balance-flow-events">
                    {selectedDate && (
                      <>
                        <time dateTime={selectedDate}>{selectedDate} UTC</time>
                        {flow?.types.map(({ key, label, color }) => (
                          <span key={key}>
                            <i style={{ backgroundColor: color }} />
                            {label} {flow[key]}
                          </span>
                        ))}
                        {!flow && <span>No balance activity</span>}
                        {flow?.assetFlows?.map(({ action, chainId, address, symbol, amount }) => (
                          <span key={`${action}:${chainId}:${address}`} title={`Chain ${chainId} · ${address}`}>
                            {action === 'deposit' ? 'Deposited' : 'Withdrawn'}:{' '}
                            {amount === null
                              ? 'Unavailable'
                              : amount.toLocaleString('en-US', { maximumFractionDigits: amount < 0.01 ? 8 : 2 })}{' '}
                            {symbol.startsWith('0x') ? `${symbol.slice(0, 6)}…${symbol.slice(-4)}` : symbol}
                          </span>
                        ))}
                        {flow?.netTransfers.map(({ chainId, address, symbol, amount }) => (
                          <span key={`${chainId}:${address}`} title={`Chain ${chainId} · ${address}`}>
                            Net transfer:{' '}
                            {amount === null
                              ? 'Unavailable'
                              : Math.abs(amount).toLocaleString('en-US', {
                                  maximumFractionDigits: Math.abs(amount) < 0.01 ? 8 : 2
                                })}{' '}
                            {symbol.startsWith('0x') ? `${symbol.slice(0, 6)}…${symbol.slice(-4)} shares` : symbol}
                            {amount ? (amount < 0 ? ' out' : ' in') : ''}
                          </span>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <dl className={vaultMetric ? 'monthly-detail-stats balance-flow-values' : 'monthly-detail-stats'}>
                {endpoints.map(({ label, point }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{endpoint(point)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div
            className="timeline-data-panel timeline-vault-legend"
            id={`${id}-breakdown`}
            inert={!showBreakdown}
            aria-hidden={!showBreakdown}
          >
            <ChartLegend
              key={String(showBreakdown)}
              inlineToggle
              items={legendSeries ?? []}
              heading={
                <div className="monthly-detail-period">
                  <strong>
                    {byChain ? 'Chain balances (USD)' : isBalance ? 'Closing vault balances' : 'Vault contributions'}
                  </strong>
                  {byChain && <time>{legendPoint?.date}</time>}
                </div>
              }
              renderItems={(entries) =>
                entries.length ? (
                  <ul className="chart-legend-items">
                    {entries.map(({ key, label, color, earningsLabel }) => (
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
                          <span className="timeline-vault-value">{formatStackValue(legendPoint?.[key], unit)}</span>
                          {earningsLabel && (
                            <span className="timeline-vault-earnings">
                              {earningsLabel === 'Unavailable' ? 'USD unavailable' : earningsLabel}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="timeline-no-vault-data">
                    {bands
                      ? isBalance
                        ? 'No vault balances.'
                        : 'No vault changed the portfolio return.'
                      : isBalance
                        ? 'Vault balances are unavailable.'
                        : 'Vault contributions are unavailable.'}
                  </p>
                )
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}
