'use client'

import { useQuery } from '@tanstack/react-query'
import { StoryChart } from '@wrapped/components/StoryChart'
import { demo } from '@wrapped/lib/demo'
import { experimentScenario, explorePortfolio, formatNumber as n, percent } from '@wrapped/lib/experiments'
import { parseWrapped, type TWrapped } from '@yearn/wrapped-contract'
import Link from 'next/link'
import { useState } from 'react'

const ideas = [
  ['overview', '01', 'The portfolio brief', 'A single screen that earns its place.'],
  ['vaults', '02', 'Your vault relationships', 'Depth, continuity and what you kept.'],
  ['networks', '03', 'Where you put down roots', 'A map of time across networks.'],
  ['returns', '04', 'The return journey', 'Progress, setbacks and month-by-month change.'],
  ['activity', '05', 'The decisions you made', 'Bursts, quiet stretches and the shape of activity.'],
  ['continuity', '06', 'Continuity & exploration', 'Compare how long you held each vault.'],
  ['story', '07', 'Three chapters, more substance', 'An editorial alternative to eleven thin slides.']
] as const
const backlog = [
  [
    'Dollar allocation over time',
    'Stacked area chart of daily vault USD balances.',
    'Needs per-vault settled valuation history; do not substitute holding days.'
  ],
  [
    'Money in, money out, money earned',
    'A cash-flow bridge from opening to closing value.',
    'Needs reconciled annual cash flows, transfers and pricing.'
  ],
  [
    'What drove my return?',
    'Per-vault contribution waterfall.',
    'Needs a verified attribution method; Growth Index alone cannot provide it.'
  ],
  [
    'Your largest moves',
    'A timeline of priced deposits, withdrawals and migrations.',
    'Needs event-level values and transaction grouping from the existing engine.'
  ],
  [
    'The portfolio you ended with',
    'Opening versus closing allocation dumbbells.',
    'Needs comparable per-vault boundary snapshots and zero-versus-missing handling.'
  ],
  [
    'Your exposure underneath',
    'Look-through asset and protocol map.',
    'Needs historical strategy and underlying exposure, not current labels.'
  ],
  [
    'The cost of moving',
    'Gas cost versus transaction size.',
    'Needs receipts and historical native-token prices; exclude internal transfers.'
  ],
  [
    'Your year versus holding the asset',
    'Paired benchmark return paths.',
    'Needs asset-specific benchmarks and explicit weighting/rebalancing assumptions.'
  ],
  [
    'Your migration story',
    'Connected vault-to-vault movement diagram.',
    'Needs receipt-based reconciliation; nearby events are not proof of a migration.'
  ],
  [
    'Your real buying power',
    'Yield, underlying asset price and FX as separate drivers.',
    'Needs agreed annual accounting and benchmark currency.'
  ],
  [
    'Your portfolio milestones',
    'First $1k / $10k / $100k and peak exposure.',
    'Needs settled USD history; crossings can reflect price changes or deposits.'
  ],
  [
    'A personal year-end letter',
    'A compact narrative with evidence links for every claim.',
    'Can combine these experiments; avoid assigning a risk profile from behavior.'
  ]
]
function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="lab-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  )
}
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="lab-panel">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
function SourceNote({ children }: { children: React.ReactNode }) {
  return <p className="lab-source">{children}</p>
}
function EmptyReturn() {
  return (
    <div className="lab-empty">
      <h3>Return needs more data.</h3>
      <p>
        We cannot build a reliable path or monthly comparison from incomplete index coverage. Your holdings and activity
        can still tell part of the story.
      </p>
    </div>
  )
}
function PortfolioExperiments({ payload, fictional }: { payload: TWrapped; fictional: boolean }) {
  const [view, setView] = useState('overview')
  const [vaultFilter, setVaultFilter] = useState('all')
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null)
  const data = explorePortfolio(payload)
  const current = ideas.find((i) => i[0] === view)!
  const selected = data.months.find((m) => m.month === selectedMonth)
  const vaults = data.ranked.filter(
    (v) => vaultFilter === 'all' || (vaultFilter === 'held' ? v.stillHolding : !v.stillHolding)
  )
  const top = data.ranked.find((v) => v.isComplete)
  const returnChart = (
    <>
      {data.validReturn ? (
        <StoryChart points={data.indexPoints.map((p) => ({ label: p.date, value: p.value }))} kind="line" />
      ) : (
        <EmptyReturn />
      )}
      <SourceNote>
        Growth Index with baseline 100. Protocol performance, not wallet profit or USD earned. Baseline:{' '}
        {payload.return.baselineDate ?? 'unavailable'}.
      </SourceNote>
    </>
  )
  const rankChart = (
    <div className="lab-ranks">
      {data.ranked.map((v, i) => (
        <div key={`${v.chainId}:${v.address}`}>
          <span>
            {v.label}
            <small>{v.stillHolding ? 'Holding at cutoff' : 'Exited by cutoff'}</small>
          </span>
          <div className="lab-track">
            <i style={{ width: `${v.isComplete ? (v.heldDays / data.elapsed) * 100 : 0}%`, opacity: 1 - i * 0.06 }} />
          </div>
          <b>{v.isComplete ? `${n(v.heldDays)}d` : 'Unknown'}</b>
        </div>
      ))}
    </div>
  )
  return (
    <>
      <div className="lab-layout">
        <aside className="lab-sidebar">
          <p>Choose an experiment</p>
          <nav aria-label="Portfolio experiments">
            {ideas.map(([id, order, title]) => (
              <button
                type="button"
                key={id}
                aria-current={view === id ? 'page' : undefined}
                onClick={() => setView(id)}
              >
                <span>{order}</span>
                {title}
              </button>
            ))}
          </nav>
          <SourceNote>
            Same wallet. Seven ways to tell a richer story. None of these screens is a final product decision.
          </SourceNote>
        </aside>
        <main className="lab-content">
          <header className="lab-view-heading">
            <span>Experiment {current[1]} / 07</span>
            <h1>{current[2]}</h1>
            <p>{current[3]}</p>
          </header>
          <div className="lab-period">
            {fictional ? 'FICTIONAL SCENARIO' : 'LIVE WALLET'} · {payload.period.start} → {payload.period.end}
            {payload.period.partial ? ' · Year to date' : ''}
          </div>
          {!payload.coverage.isComplete && (
            <div className="lab-warning">Some data is incomplete. {payload.coverage.issues.join(' ')}</div>
          )}
          {view === 'overview' && (
            <>
              <div className="lab-metrics">
                <Metric
                  label="Protocol return"
                  value={percent(payload.return.pct)}
                  detail="Calendar-year Growth Index"
                />
                <Metric
                  label="Average simultaneous vaults"
                  value={data.averageConcurrent === null ? 'Unavailable' : n(data.averageConcurrent)}
                  detail="Sum of vault-days ÷ elapsed days"
                />
                <Metric
                  label="Holding at cutoff"
                  value={`${data.retained} / ${payload.vaults.length}`}
                  detail={`${data.exited} exited · ${data.missingVaults} uncertain histories`}
                />
                <Metric
                  label="Active / observed months"
                  value={`${data.activeMonths} / ${data.months.length}`}
                  detail={`${data.activityTotal} indexed events`}
                />
              </div>
              <div className="lab-grid">
                <Panel title="How your return unfolded">{returnChart}</Panel>
                <Panel title="The vaults you spent time in">
                  {rankChart}
                  <SourceNote>
                    Days with positive shares, not dollar allocation. Simultaneous holdings overlap.
                  </SourceNote>
                </Panel>
              </div>
              <div className="lab-takeaway">
                <h3>What stands out</h3>
                <p>
                  {top
                    ? `${top.label} was your longest verified hold, with ${n(top.heldDays)} observed days. `
                    : 'Holding history is incomplete. '}
                  {data.activityTotal > 0
                    ? `${data.busiest?.month} was the busiest observed month, with ${data.busiest?.count} indexed events. `
                    : 'No new indexed activity was recorded in the observed months. '}
                  {data.averageConcurrent !== null &&
                    `Across ${data.elapsed} days, your holdings averaged ${n(data.averageConcurrent)} concurrent vaults.`}
                </p>
              </div>
            </>
          )}
          {view === 'vaults' && (
            <>
              <div className="lab-metrics">
                <Metric label="Vaults encountered" value={String(payload.vaults.length)} />
                <Metric label="Held at cutoff" value={String(data.retained)} />
                <Metric label="Exited at cutoff" value={String(data.exited)} />
                <Metric label="Known vault-days" value={n(data.totalDays)} detail="Not unique calendar days" />
              </div>
              <Panel title="A ledger of your relationships">
                <div className="lab-filters" aria-label="Filter vaults">
                  {[
                    ['all', 'All vaults'],
                    ['held', 'Holding'],
                    ['exited', 'Exited']
                  ].map(([id, label]) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={vaultFilter === id}
                      onClick={() => setVaultFilter(id!)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="lab-table-scroll">
                  <table className="lab-table">
                    <thead>
                      <tr>
                        <th>Vault / network</th>
                        <th>Days held</th>
                        <th>Longest stretch</th>
                        <th>Continuity</th>
                        <th>At cutoff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vaults.map((v) => (
                        <tr key={`${v.chainId}:${v.address}`}>
                          <td>
                            <details>
                              <summary>
                                {v.label}
                                <small>
                                  {payload.coverage.chains.find((c) => c.id === v.chainId)?.name ?? v.chainId}
                                </small>
                              </summary>
                              <p className="lab-address">{v.address}</p>
                              <a
                                href={`https://yearn.fi/vaults/${v.chainId}/${v.address}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Explore vault ↗
                              </a>
                            </details>
                          </td>
                          <td>{v.isComplete ? n(v.heldDays) : 'Unknown'}</td>
                          <td>{v.isComplete ? `${n(v.longestStreakDays)}d` : 'Unknown'}</td>
                          <td>
                            {v.isComplete && v.heldDays > 0 ? `${n((v.longestStreakDays / v.heldDays) * 100)}%` : '—'}
                          </td>
                          <td>{!v.isComplete ? 'Uncertain' : v.stillHolding ? 'Holding' : 'Exited'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {vaults.length === 0 && <p>No vaults in this filter.</p>}
                </div>
                <SourceNote>
                  Continuity = longest uninterrupted hold ÷ total days held in this vault. A lower ratio can indicate
                  separate holding stretches; it is not a measure of conviction or investment quality.
                </SourceNote>
              </Panel>
            </>
          )}
          {view === 'networks' && (
            <>
              <div className="lab-grid">
                <Panel title="Your network footprint">
                  <div className="lab-mosaic">
                    {data.chains
                      .filter((c) => c.days > 0)
                      .map((c, i) => (
                        <div
                          key={c.id}
                          style={{
                            flexGrow: c.days,
                            background: `color-mix(in srgb, var(--color-primary) ${15 + i * 10}%, var(--color-surface))`
                          }}
                        >
                          <strong>{c.name}</strong>
                          <b>{n(c.share!)}%</b>
                          <span>
                            {n(c.days)} vault-days · {c.vaults} vaults
                          </span>
                        </div>
                      ))}
                  </div>
                  {data.totalDays === 0 && <p>No complete positive holding durations available.</p>}
                  <SourceNote>
                    Area represents each network’s share of known vault-days. This is a time footprint, never a share of
                    portfolio dollars. Incomplete vaults are excluded.
                  </SourceNote>
                </Panel>
                <Panel title="What makes up each network">
                  {data.chains.map((c) => (
                    <div className="lab-network" key={c.id}>
                      <h4>
                        {c.name} <small>{n(c.days)} vault-days</small>
                      </h4>
                      {data.completeVaults
                        .filter((v) => v.chainId === c.id)
                        .map((v) => (
                          <p key={v.address}>
                            <span>{v.label}</span>
                            <b>{n(v.heldDays)}d</b>
                          </p>
                        ))}
                    </div>
                  ))}
                </Panel>
              </div>
              <div className="lab-takeaway">
                <h3>Time footprint ≠ financial exposure</h3>
                <p>
                  A small position held for 300 days occupies more area here than a large position held for 30. A future
                  dollar-weighted view needs historical valuations; this screen answers where you spent time.
                </p>
              </div>
            </>
          )}
          {view === 'returns' && (
            <>
              <div className="lab-metrics">
                <Metric label="Period return" value={percent(payload.return.pct)} />
                <Metric
                  label="Largest observed peak-to-trough decline"
                  value={percent(data.drawdown)}
                  detail="Daily Growth Index, includes opening baseline"
                />
                <Metric
                  label="Observed index days"
                  value={String(payload.return.points.filter((p) => p.value !== null).length)}
                />
                <Metric label="Baseline" value={payload.return.baselineDate ?? 'Unavailable'} />
              </div>
              <Panel title="The full journey, including setbacks">{returnChart}</Panel>
              <Panel title="Every month has a different shape">
                <div className="lab-months">
                  {data.months.map((m) => (
                    <button
                      type="button"
                      key={m.month}
                      aria-pressed={selectedMonth === m.month}
                      onClick={() => setSelectedMonth(m.month)}
                      className={m.return === null ? 'unknown' : m.return < 0 ? 'negative' : 'positive'}
                    >
                      <span>
                        {m.month.slice(5)}
                        {m.partial ? ' · to date' : ''}
                      </span>
                      <strong>{percent(m.return)}</strong>
                      <small>{m.count} indexed events</small>
                    </button>
                  ))}
                </div>
                <p className="lab-month-detail" aria-live="polite">
                  {selected
                    ? `${selected.month}: ${percent(selected.return)} through ${selected.end ?? 'unavailable'}. ${selected.count} indexed events. Returns compound; monthly percentages should not be added.`
                    : 'Select a month to inspect its return and activity together.'}
                </p>
                <SourceNote>
                  Month-end index ÷ previous month-end index − 1. The first month starts at the validated annual
                  baseline or first exposed day. No annualizing. Event counts explain timing, not the cause of a return.
                </SourceNote>
              </Panel>
            </>
          )}
          {view === 'activity' && (
            <>
              <div className="lab-metrics">
                <Metric label="Indexed events" value={String(data.activityTotal)} detail="Not unique transactions" />
                <Metric label="Active months" value={String(data.activeMonths)} />
                <Metric label="Quiet observed months" value={String(data.quietMonths)} />
                <Metric label="Busiest observed month" value={data.busiest?.count ? data.busiest.month : 'None'} />
              </div>
              <div className="lab-grid">
                <Panel title="A calendar of decisions">
                  <div className="lab-calendar">
                    {data.months.map((m) => (
                      <button
                        type="button"
                        key={m.month}
                        onClick={() => setSelectedMonth(m.month)}
                        aria-pressed={selectedMonth === m.month}
                      >
                        <span>{m.month}</span>
                        <div className="lab-bar">
                          <i
                            style={{ height: `${(m.count / Math.max(1, ...data.months.map((x) => x.count))) * 100}%` }}
                          />
                        </div>
                        <strong>{m.count}</strong>
                      </button>
                    ))}
                  </div>
                  <p aria-live="polite">
                    {selected
                      ? `${selected.month}: ${selected.count} indexed events${selected.partial ? ' (partial month)' : ''}.`
                      : 'Select a month. Zero means no indexed events in that observed month.'}
                  </p>
                </Panel>
                <Panel title="What those events include">
                  {[
                    ['Deposits', payload.activity.deposits],
                    ['Withdrawals', payload.activity.withdrawals],
                    ['Share transfers', payload.activity.transfers]
                  ].map(([label, count]) => (
                    <div className="lab-event" key={label}>
                      <span>{label}</span>
                      <strong>{count}</strong>
                    </div>
                  ))}
                  <SourceNote>
                    These categories exclude direct staking deposit/withdrawal flows; the monthly event stream can also
                    include staking activity. Category totals therefore need not equal the calendar total. Transfers are
                    not necessarily new money or realized gains.
                  </SourceNote>
                </Panel>
              </div>
              <div className="lab-takeaway">
                <h3>
                  {data.activityTotal
                    ? 'Activity is a pattern, not a score.'
                    : 'A quiet year can still be a year invested.'}
                </h3>
                <p>
                  {data.quietMonths} observed months had no indexed events. This does not imply that positions were
                  empty, idle or unproductive. We do not infer buying or selling intent from event counts.
                </p>
              </div>
            </>
          )}
          {view === 'continuity' && (
            <>
              <Panel title="How each holding compares">
                <div className="lab-scatter">
                  <svg
                    viewBox="0 0 700 340"
                    role="img"
                    aria-label="Vault holding duration versus longest uninterrupted stretch"
                  >
                    <path d="M60 20V290H670" fill="none" stroke="currentColor" opacity=".3" />
                    <path d="M60 290L670 20" stroke="currentColor" strokeDasharray="5 5" opacity=".2" />
                    <text x="65" y="17">
                      Longest stretch (days)
                    </text>
                    <text x="450" y="330">
                      Total held days →
                    </text>
                    {[0, 0.5, 1].map((t) => (
                      <g key={t}>
                        <text x={45} y={295 - t * 270} textAnchor="end">
                          {n(t * data.elapsed, 0)}
                        </text>
                        <text x={60 + t * 610} y="310">
                          {n(t * data.elapsed, 0)}
                        </text>
                      </g>
                    ))}
                    {data.completeVaults.map((v, i) => (
                      <g key={`${v.chainId}:${v.address}`}>
                        <circle
                          cx={60 + (v.heldDays / data.elapsed) * 610}
                          cy={290 - (v.longestStreakDays / data.elapsed) * 270}
                          r="8"
                          fill="var(--color-primary)"
                          opacity={v.stillHolding ? 1 : 0.4}
                        >
                          <title>
                            {v.label}: {n(v.heldDays)} days held, longest stretch {n(v.longestStreakDays)} days
                          </title>
                        </circle>
                        <text
                          x={60 + (v.heldDays / data.elapsed) * 610}
                          y={278 - (v.longestStreakDays / data.elapsed) * 270 - (i % 2) * 12}
                          textAnchor="end"
                        >
                          {v.label}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
                <SourceNote>
                  On the dotted diagonal, the longest stretch equals total holding time. Further below it, holding time
                  was split across stretches. Solid points are still held at cutoff; faded points exited. Only complete
                  share histories are plotted.
                </SourceNote>
              </Panel>
              <Panel title="Read the chart against the actual holdings">{rankChart}</Panel>
            </>
          )}
          {view === 'story' && (
            <div className="lab-editorial">
              <section>
                <span>Chapter 01 · Where you stayed</span>
                <h2>{top ? `${n(top.heldDays)} days with ${top.label}.` : 'Part of the holding story is missing.'}</h2>
                <p>
                  {payload.vaults.length} vault families across {payload.coverage.chains.length} networks.{' '}
                  {data.retained} were still held at the cutoff. These numbers belong together: exploration, duration
                  and the positions you kept.
                </p>
                {rankChart}
              </section>
              <section>
                <span>Chapter 02 · How it unfolded</span>
                <h2>
                  {payload.return.pct === null
                    ? 'An honest gap in the story.'
                    : `${percent(payload.return.pct)} protocol return.`}
                </h2>
                <p>
                  {data.drawdown === null
                    ? 'We need complete pricing before describing this journey.'
                    : `The largest observed decline from an earlier index peak was ${percent(data.drawdown)}. The final number tells less than the path taken to reach it.`}
                </p>
                {returnChart}
              </section>
              <section>
                <span>Chapter 03 · Your rhythm</span>
                <h2>
                  {data.activityTotal
                    ? `${data.activeMonths} months of activity. ${data.quietMonths} quiet ones.`
                    : 'No new moves. Still a portfolio.'}
                </h2>
                <p>
                  {data.activityTotal} indexed events in the observed period. A quiet month does not mean no holdings. A
                  busy month does not establish skill, risk appetite or profit.
                </p>
                <StoryChart points={data.months.map((m) => ({ label: m.month, value: m.count }))} kind="bars" />
              </section>
            </div>
          )}
          <details className="lab-method">
            <summary>Inspect source data & calculation boundaries</summary>
            <p>
              Source: existing yearn.fi holdings engine. Generated {payload.generatedAt}. One wallet only. Vault
              durations count overlapping positive-share intervals, bounded to the recap period. All dates are UTC. No
              new data provider or accounting method is introduced.
            </p>
            <pre>{JSON.stringify(payload, null, 2)}</pre>
          </details>
        </main>
      </div>
      <section className="lab-backlog">
        <h2>Twelve more directions worth pursuing</h2>
        <p>
          These are concepts, not computed results. Each names the data work needed before it can become a trustworthy
          portfolio insight.
        </p>
        <div>
          {backlog.map(([title, visual, boundary]) => (
            <article key={title}>
              <h3>{title}</h3>
              <p>{visual}</p>
              <small>{boundary}</small>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}

function LiveGallery({ address }: { address: string }) {
  const query = useQuery({
    queryKey: ['wrapped-experiments', address.toLowerCase()],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/recap?address=${encodeURIComponent(address)}&year=2026`, {
        signal,
        cache: 'no-store'
      })
      if (!response.ok) throw new Error((await response.json()).error || 'Recap unavailable')
      return parseWrapped(await response.json())
    },
    retry: false
  })
  if (query.isPending)
    return (
      <div className="lab-empty">
        <h2>Loading your portfolio experiments…</h2>
        <p>Using the same Yearn holdings data as your recap.</p>
      </div>
    )
  if (query.isError)
    return (
      <div className="lab-empty" role="alert">
        <h2>Could not load this wallet.</h2>
        <p>{query.error.message}</p>
        <button type="button" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    )
  return <PortfolioExperiments key={address} payload={query.data} fictional={false} />
}
export function ExperimentGallery({ address }: { address?: string }) {
  const [scenario, setScenario] = useState(address ? 'live' : 'explorer')
  return (
    <div className="lab-shell">
      <header className="lab-topbar">
        <Link href={address ? `/?address=${address}` : '/'}>← Yearn Wrapped</Link>
        <span>Portfolio story lab</span>
      </header>
      <section className="lab-intro">
        <h1>Your year deserves more than a number.</h1>
        <p>
          Seven working experiments. Explore the same portfolio from different angles, then decide what deserves a
          chapter.
        </p>
        <label>
          Data to explore{' '}
          <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
            {address && <option value="live">This wallet · live data</option>}
            <option value="explorer">Fictional · multi-vault explorer</option>
            <option value="quiet">Fictional · quiet holder</option>
            <option value="loss">Fictional · a down year</option>
            <option value="incomplete">Fictional · missing data</option>
            <option value="original">Fictional · original demo</option>
          </select>
        </label>
        {scenario !== 'live' && (
          <p className="lab-fixture">
            Fictional data for visual exploration. Switch to a live wallet to see its actual indexed history.
          </p>
        )}
        {!address && <Link href="/">Look up a wallet first to explore real data →</Link>}
      </section>
      {scenario === 'live' && address ? (
        <LiveGallery address={address} />
      ) : (
        <PortfolioExperiments key={scenario} payload={experimentScenario(demo, scenario)} fictional />
      )}
    </div>
  )
}
