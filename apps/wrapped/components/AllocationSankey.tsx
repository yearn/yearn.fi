'use client'

import { AllocationTimeline } from '@wrapped/components/AllocationTimeline'
import {
  exampleCashFlows,
  exampleCashFlowTimeline,
  exampleRebalances,
  sankeyLegs,
  type TSankeyFrame,
  type TSankeyTimeline
} from '@wrapped/lib/allocationSankey'
import { useEffect, useState } from 'react'

const colors = ['#0657f9', '#008276', '#7459dc', '#ad5c12', '#bf3977', '#667892', '#4583c9', '#618017']
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const key = (column: number, name: string) => `${column}:${name}`

function Diagram({ frame, example, palette }: { frame: TSankeyFrame; example: boolean; palette: Map<string, string> }) {
  const captions = example ? ['Withdraw from', 'Idle funds', 'Allocate to'] : ['Portfolio', 'Network', 'Vault']
  const columns = captions.map((_, column) => {
    const totals = new Map<string, number>()
    frame.links.forEach((link) => {
      const name = link.nodes[column]!
      totals.set(name, (totals.get(name) ?? 0) + link.usd)
    })
    return [...totals].sort((a, b) => b[1] - a[1])
  })
  const flowTotal = frame.links.reduce((sum, link) => sum + link.usd, 0)
  const gap = 6
  const scale = (200 - (Math.max(1, ...columns.map((column) => column.length)) - 1) * gap) / (flowTotal || 1)
  const nodes = columns.map((column, index) => {
    const position = { y: (220 - (flowTotal * scale + Math.max(0, column.length - 1) * gap)) / 2 }
    return new Map(
      column.map(([name, value]) => {
        const node = { name, value, x: [6, 301, 596][index]!, y: position.y, height: value * scale }
        position.y += node.height + gap
        return [name, node]
      })
    )
  })
  const color = (column: number, name: string) => palette.get(key(column, name)) ?? colors[0]!
  const ribbons = ([0, 1] as const).flatMap((leg) => {
    const start = new Map<string, number>()
    const end = new Map<string, number>()
    return [...sankeyLegs(frame.links, leg)].map(([id, link]) => {
      const source = nodes[leg]!.get(link.from)!
      const target = nodes[leg + 1]!.get(link.to)!
      const y1 = start.get(link.from) ?? source.y
      const y2 = end.get(link.to) ?? target.y
      const height = link.usd * scale
      const x1 = source.x + 8
      const x2 = target.x
      const midpoint = (x1 + x2) / 2
      start.set(link.from, y1 + height)
      end.set(link.to, y2 + height)
      return {
        id: `${leg}:${id}`,
        path: `M${x1},${y1} C${midpoint},${y1} ${midpoint},${y2} ${x2},${y2} V${y2 + height} C${midpoint},${y2 + height} ${midpoint},${y1 + height} ${x1},${y1 + height}Z`,
        color: example && leg === 0 ? color(0, link.from) : color(leg + 1, link.to),
        label: `${link.from} → ${link.to} · ${usd.format(link.usd)}`
      }
    })
  })
  if (frame.total === null) return <div className="sankey-empty">Allocation unavailable for this date.</div>
  if (!flowTotal) return <div className="sankey-empty">No vault balances on this date.</div>
  return (
    <div className="sankey-diagram" data-example={example}>
      <div className="sankey-columns">
        {captions.map((caption) => (
          <span key={caption}>{caption}</span>
        ))}
      </div>
      <svg
        viewBox="0 0 610 220"
        preserveAspectRatio="none"
        role="img"
        aria-label={example ? 'Illustrative strategy reallocation' : 'Portfolio allocation by network and vault'}
      >
        {ribbons.map((ribbon) => (
          <path key={ribbon.id} d={ribbon.path} fill={ribbon.color}>
            <title>{ribbon.label}</title>
          </path>
        ))}
        {nodes.flatMap((column, index) =>
          [...column.values()].map((node) => (
            <rect
              key={key(index, node.name)}
              x={node.x}
              y={node.y}
              width={8}
              height={node.height}
              rx={2}
              fill={color(index, node.name)}
            >
              <title>{`${node.name} · ${usd.format(node.value)}`}</title>
            </rect>
          ))
        )}
      </svg>
      <div className="sankey-legend">
        {nodes.map((column, index) => (
          <ul key={captions[index]}>
            {[...column.values()].map((node) => (
              <li key={node.name} title={`${node.name} · ${usd.format(node.value)}`}>
                <i style={{ background: color(index, node.name) }} aria-hidden="true" />
                <span>{node.name}</span>
                <b>{node.value / flowTotal < 0.01 ? '<1' : Math.round((node.value / flowTotal) * 100)}%</b>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  )
}

export function AllocationSankey({
  frames,
  allocationTimeline
}: {
  frames?: TSankeyFrame[]
  allocationTimeline?: TSankeyTimeline
}) {
  const [mode, setMode] = useState(allocationTimeline ? 'timeline' : frames ? 'portfolio' : 'example')
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const example = mode === 'example'
  const cashExample = mode === 'cash-example'
  const showTimeline = cashExample ? exampleCashFlowTimeline : mode === 'timeline' ? allocationTimeline : undefined
  const timeline = example ? exampleRebalances : (frames ?? [])
  const frame = timeline[step]
  const labels = [
    ...new Set(
      timeline.flatMap((item) => item.links.flatMap((link) => link.nodes.map((name, index) => key(index, name))))
    )
  ]
  const palette = new Map(labels.map((label, index) => [label, colors[index % colors.length]!]))

  // Schedule discrete dates and cancel playback when the user changes views.
  useEffect(() => {
    if (!playing) return
    const timeout = window.setTimeout(() => {
      setStep(step + 1)
      if (step + 1 >= timeline.length - 1) setPlaying(false)
    }, 1900)
    return () => window.clearTimeout(timeout)
  }, [playing, step, timeline.length])

  return (
    <section className="allocation-sankey" aria-label="Allocation Sankey" data-mode={showTimeline ? 'timeline' : mode}>
      <div className="sankey-toolbar">
        <select
          aria-label="Sankey data"
          value={mode}
          onChange={(event) => {
            setMode(event.target.value)
            setPlaying(false)
            setStep(0)
          }}
        >
          {allocationTimeline && <option value="timeline">Allocation timeline</option>}
          {frames && <option value="portfolio">Wallet snapshots</option>}
          <option value="cash-example">Fictional cash flows</option>
          <option value="example">Fictional vault rebalance</option>
        </select>
        {!showTimeline && (
          <button
            type="button"
            disabled={timeline.length < 2}
            onClick={() => {
              if (!playing && step >= timeline.length - 1) setStep(0)
              setPlaying(!playing)
            }}
          >
            {playing ? 'Pause' : step === timeline.length - 1 ? 'Replay' : 'Play'}
          </button>
        )}
      </div>
      {showTimeline ? (
        <AllocationTimeline timeline={showTimeline} cashFlows={cashExample ? exampleCashFlows : undefined} />
      ) : (
        <>
          <div className="sankey-frame" key={`${mode}:${step}`}>
            {frame ? (
              <>
                <div className="sankey-summary" aria-live={playing ? 'off' : 'polite'}>
                  <strong>{frame.total === null ? 'Unavailable' : usd.format(frame.total)}</strong>
                  <span>
                    {example ? 'Reallocated · fictional' : 'Vault value'} · {date.format(new Date(frame.date))}
                  </span>
                </div>
                <Diagram frame={frame} example={example} palette={palette} />
              </>
            ) : (
              <div className="sankey-empty">No allocation snapshots are available.</div>
            )}
          </div>
          <div className="sankey-steps" aria-label="Select a date">
            {timeline.map((item, index) => (
              <button
                type="button"
                key={item.date}
                aria-pressed={index === step}
                aria-label={date.format(new Date(item.date))}
                onClick={() => {
                  setPlaying(false)
                  setStep(index)
                }}
              >
                <time dateTime={item.date}>{item.date}</time>
              </button>
            ))}
          </div>
        </>
      )}
      <p className="sankey-note">
        {cashExample
          ? 'Fictional portfolio. Gray ribbons cross the Yearn boundary. Internal vault moves stay in color.'
          : showTimeline
            ? 'Ribbons connect observed vault values. External cash flows are unavailable from these snapshots.'
            : example
              ? 'Fictional strategy movements through idle funds. Ribbon width shows each transfer’s share of the event.'
              : 'Dated holdings. Ribbon widths show share of that date’s vault value. Changes may reflect trades, cash flows, or prices.'}
      </p>
    </section>
  )
}
