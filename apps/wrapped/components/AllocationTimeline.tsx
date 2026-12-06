'use client'

import type { TSankeyCashFlow, TSankeyTimeline } from '@wrapped/lib/allocationSankey'
import { useState } from 'react'

const palette = ['#0657f9', '#008276', '#7459dc', '#ad5c12', '#bf3977', '#667892', '#328bbd', '#618017']
const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const tickAmount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact' })
const width = 1000
const height = 300
const barWidth = 26
const flowColors = { deposit: '#8993a3', withdrawal: '#535e6f' }

type TRibbonEnd = { x: number; top: number; bottom: number }

function ribbonPath(from: TRibbonEnd, to: TRibbonEnd) {
  const mid = (from.x + to.x) / 2
  return `M${from.x},${from.top} C${mid},${from.top} ${mid},${to.top} ${to.x},${to.top} V${to.bottom} C${mid},${to.bottom} ${mid},${from.bottom} ${from.x},${from.bottom}Z`
}

function tickSize(max: number) {
  if (!max) return 1
  const unit = 10 ** Math.floor(Math.log10(max / 4))
  return unit * ([1, 2, 2.5, 5, 10].find((step) => step * unit >= max / 4) ?? 10)
}

export function AllocationTimeline({
  timeline,
  cashFlows
}: {
  timeline: TSankeyTimeline
  cashFlows?: TSankeyCashFlow[]
}) {
  const [selected, setSelected] = useState('')
  const { columns, series } = timeline
  const max = Math.max(0, ...columns.map(({ values }) => [...values.values()].reduce((sum, value) => sum + value, 0)))
  const external = (period: TSankeyCashFlow[], kind: 'deposit' | 'withdrawal') =>
    period.reduce((sum, flow) => sum + (flow.kind === kind ? flow.usd : 0), 0)
  const periods = columns.map(({ date }) => cashFlows?.filter((flow) => flow.end === date) ?? [])
  const room = cashFlows
    ? max * 0.06 +
      Math.max(0, ...periods.flatMap((period) => [external(period, 'deposit'), external(period, 'withdrawal')]))
    : 0
  const step = tickSize(max + room)
  const ceiling = step * 4
  const y = (usd: number) => height * (1 - usd / ceiling)
  const firstDate = Date.parse(columns[0]?.date ?? '')
  const dateSpan = Date.parse(columns.at(-1)?.date ?? '') - firstDate
  const stacks = columns.map((column) => {
    const fraction = dateSpan > 0 ? (Date.parse(column.date) - firstDate) / dateSpan : 0.5
    const x = 0.08 * width + fraction * 0.84 * width
    const items = series.reduce<{
      total: number
      segments: Map<string, { bottom: number; top: number; value: number }>
    }>(
      ({ total, segments }, vault) => {
        const value = column.values.get(vault.id) ?? 0
        if (value <= 0) return { total, segments }
        segments.set(vault.id, { bottom: y(total), top: y(total + value), value })
        return { total: total + value, segments }
      },
      { total: 0, segments: new Map() }
    )
    return { ...column, x, segments: items.segments }
  })
  const color = (index: number) => palette[index % palette.length]!
  const selectedVault = series.find(({ id }) => id === selected)

  if (!columns.length) return <p className="sankey-empty">No allocation snapshots are available.</p>

  return (
    <div className="sankey-frame allocation-timeline">
      <div className="allocation-timeline-toolbar">
        <span>Value in vaults (USD)</span>
        <select aria-label="Highlight vault" value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">All vaults</option>
          {series.map(({ id, label }) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {cashFlows && (
        <div className="allocation-cash-legend">
          <span style={{ '--flow-color': flowColors.deposit } as React.CSSProperties}>
            External deposits <b>+{amount.format(external(cashFlows, 'deposit'))}</b>
          </span>
          <span style={{ '--flow-color': flowColors.withdrawal } as React.CSSProperties}>
            External withdrawals <b>−{amount.format(external(cashFlows, 'withdrawal'))}</b>
          </span>
        </div>
      )}
      <div className="allocation-timeline-body">
        <div className="allocation-timeline-ticks" aria-hidden="true">
          {[4, 3, 2, 1, 0].map((tick) => (
            <span key={tick} style={{ top: `${(1 - tick / 4) * 100}%` }}>
              {tickAmount.format(tick * step)}
            </span>
          ))}
        </div>
        <div className="allocation-timeline-plot">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Stacked wallet value in each vault over time, on a shared USD scale"
          >
            {[0, 1, 2, 3, 4].map((tick) => (
              <line
                key={tick}
                className="allocation-timeline-grid"
                x1="0"
                x2={width}
                y1={y(tick * step)}
                y2={y(tick * step)}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <g className="allocation-timeline-ribbons">
              {stacks.slice(1).flatMap((right, index) => {
                const left = stacks[index]!
                const x1 = left.x + barWidth / 2
                const x2 = right.x - barWidth / 2
                const period = periods[index + 1]!
                const outgoing = new Map<string, number>()
                const incoming = new Map<string, number>()
                const rail = { deposit: y(max * 1.06), withdrawal: y(max * 1.06) }
                const movements = period.map((flow) => {
                  const thickness = (height * flow.usd) / ceiling
                  const cut = (stack: typeof left, vault: string, x: number, used: Map<string, number>) => {
                    const top = stack.segments.get(vault)!.top + (used.get(vault) ?? 0)
                    used.set(vault, (used.get(vault) ?? 0) + thickness)
                    return { x, top, bottom: top + thickness }
                  }
                  const greyEnd = (kind: 'deposit' | 'withdrawal', x: number) => {
                    const bottom = rail[kind]
                    rail[kind] -= thickness
                    return { x, top: bottom - thickness, bottom }
                  }
                  const from = flow.from ? cut(left, flow.from, x1, outgoing) : greyEnd('deposit', x1 + (x2 - x1) * 0.6)
                  const to = flow.to ? cut(right, flow.to, x2, incoming) : greyEnd('withdrawal', x1 + (x2 - x1) * 0.4)
                  const label =
                    flow.kind === 'deposit'
                      ? `External deposit → ${flow.to}`
                      : flow.kind === 'withdrawal'
                        ? `${flow.from} → External withdrawal`
                        : `${flow.from} → ${flow.to} · Internal move`
                  const fill =
                    flow.kind === 'reallocation'
                      ? color(series.findIndex(({ id }) => id === flow.from))
                      : flowColors[flow.kind]
                  return (
                    <path
                      key={`${right.date}:${flow.kind}:${flow.from}:${flow.to}`}
                      data-flow={flow.kind}
                      d={ribbonPath(from, to)}
                      fill={fill}
                      opacity={selected && selected !== flow.from && selected !== flow.to ? 0.1 : 0.62}
                    >
                      <title>{`${label} · ${amount.format(flow.usd)}`}</title>
                    </path>
                  )
                })
                const held = series.flatMap((vault, vaultIndex) => {
                  const from = left.segments.get(vault.id)
                  const to = right.segments.get(vault.id)
                  if (!from || !to) return []
                  const leftTop = from.top + (outgoing.get(vault.id) ?? 0)
                  const rightTop = to.top + (incoming.get(vault.id) ?? 0)
                  if (leftTop >= from.bottom || rightTop >= to.bottom) return []
                  return [
                    <path
                      key={`${left.date}:${vault.id}`}
                      data-vault={vault.id}
                      d={ribbonPath(
                        { x: x1, top: leftTop, bottom: from.bottom },
                        { x: x2, top: rightTop, bottom: to.bottom }
                      )}
                      fill={color(vaultIndex)}
                      opacity={selected && selected !== vault.id ? 0.07 : 0.36}
                    >
                      <title>{`${vault.label}: ${amount.format(from.value)} → ${amount.format(to.value)}`}</title>
                    </path>
                  ]
                })
                return [...held, ...movements]
              })}
            </g>
            {stacks.flatMap((stack) =>
              series.flatMap((vault, index) => {
                const segment = stack.segments.get(vault.id)
                return segment
                  ? [
                      <rect
                        key={`${stack.date}:${vault.id}`}
                        data-vault={vault.id}
                        data-date={stack.date}
                        x={stack.x - barWidth / 2}
                        y={segment.top}
                        width={barWidth}
                        height={segment.bottom - segment.top}
                        fill={color(index)}
                        opacity={selected && selected !== vault.id ? 0.19 : 1}
                      >
                        <title>{`${stack.date} · ${vault.label} · ${amount.format(segment.value)}`}</title>
                      </rect>
                    ]
                  : []
              })
            )}
          </svg>
        </div>
        <div className="allocation-timeline-dates" aria-label={selectedVault?.label ?? 'Wallet value by snapshot date'}>
          {stacks.map((stack) => {
            const value = stack.total === null ? null : selected ? (stack.values.get(selected) ?? 0) : stack.total
            return (
              <div key={stack.date} style={{ left: `${(stack.x / width) * 100}%` }}>
                <time dateTime={stack.date}>{stack.date}</time>
                <strong>{value === null ? 'Unavailable' : amount.format(value)}</strong>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
