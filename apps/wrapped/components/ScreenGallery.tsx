'use client'

import { useQuery } from '@tanstack/react-query'
import { AllocationSankey } from '@wrapped/components/AllocationSankey'
import { LivePerformanceScreen } from '@wrapped/components/LivePerformanceScreen'
import { MonthlyActivityChart } from '@wrapped/components/MonthlyActivityChart'
import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { Hero, Lines, Note, Rows, Segments, Stats } from '@wrapped/components/ScreenPrimitives'
import { demo } from '@wrapped/lib/demo'
import { experimentScenario, explorePortfolio, percent } from '@wrapped/lib/experiments'
import {
  mockAccounting as a,
  mockNeeds,
  mockPath,
  mockPortfolioPoints,
  money,
  screenIdeas,
  signedPct,
  mockVaults as vs
} from '@wrapped/lib/performanceMockups'
import { parseLivePerformance, parseWrapped, type TWrapped } from '@yearn/wrapped-contract'
import Link from 'next/link'
import { useEffect, useState } from 'react'

function MockScreen({ id, payload, fictional }: { id: string; payload: TWrapped; fictional: boolean }) {
  const [selected, setSelected] = useState(0)
  const [page, setPage] = useState(0)
  const d = explorePortfolio(payload)
  const v = vs[selected % vs.length]!
  const financial = fictional || !['brief', 'vaults', 'networks', 'activity', 'continuity', 'chapters'].includes(id)
  const path = d.indexPoints.flatMap((p) => (p.value === null ? [] : [Number((p.value - 100).toFixed(4))]))
  const result = financial ? signedPct(a.protocolReturn) : percent(payload.return.pct)
  const performance = (
    <>
      <Lines
        series={financial ? [mockPath(a.protocolReturn, -a.drawdown)] : [path]}
        legend={['Portfolio Growth Index']}
      />
      <Stats
        items={[
          { label: 'Worst daily drawdown', value: financial ? signedPct(a.drawdown) : percent(d.drawdown) },
          { label: 'At cutoff', value: payload.period.end.slice(5) }
        ]}
      />
    </>
  )
  if (id === 'sankey') return <AllocationSankey />
  if (id === 'brief')
    return (
      <>
        <Hero value={result} label="Protocol return · calendar year to date" />
        <PerformanceTimeline
          points={financial ? mockPortfolioPoints : payload.return.points}
          unit="index"
          baselineDate={financial ? '2025-12-31' : payload.return.baselineDate}
          interactive
          dateLabels={['Jan', 'Nov']}
        />
        <Stats
          items={
            financial
              ? [
                  { label: 'Investment result', value: money(a.earnings) },
                  { label: 'Closing value', value: money(a.closing) },
                  { label: 'Net added', value: money(a.deposits - a.withdrawals) }
                ]
              : [
                  { label: 'Vaults held', value: String(payload.vaults.length) },
                  { label: 'Still holding', value: String(d.retained) },
                  { label: 'Indexed events', value: String(d.activityTotal) }
                ]
          }
        />
        <Note>
          {financial
            ? '$33,000 balance growth = $25,000 net inflows + $8,000 investment result.'
            : 'Growth Index is protocol performance, not personal profit or USD earned.'}
        </Note>
      </>
    )
  if (id === 'vaults')
    return (
      <>
        <Hero
          value={financial ? money(a.earnings) : `${payload.vaults.length} vaults`}
          label={financial ? 'Investment result, with each vault’s part' : 'Your longest verified holdings'}
        />
        {financial ? (
          <Rows
            items={vs.map((x) => ({
              label: x.name,
              sub: `${signedPct(x.returnPct)} holding-period return`,
              value: money(x.earned),
              fraction: x.earned / a.earnings
            }))}
          />
        ) : (
          <>
            <Rows
              items={d.ranked.slice(page * 4, page * 4 + 4).map((x) => ({
                label: x.label,
                id: `${x.chainId}:${x.address}`,
                sub: x.isComplete
                  ? `${x.stillHolding ? 'Holding' : 'Exited'} · ${x.longestStreakDays.toFixed(0)}d longest stretch`
                  : 'Incomplete history',
                value: x.isComplete ? `${x.heldDays.toFixed(0)}d` : 'Unknown',
                fraction: x.isComplete ? x.heldDays / d.elapsed : 0
              }))}
            />
            <Segments
              labels={Array.from({ length: Math.max(1, Math.ceil(d.ranked.length / 4)) }, (_, i) => String(i + 1))}
              active={page}
              onSelect={setPage}
            />
          </>
        )}
        <Note>
          {financial
            ? 'Dollar contribution is not a percentage-return ranking. Tap the vault scorecard for the full comparison.'
            : 'Days held measure time, not dollars. Four vaults per page; use the page buttons.'}
        </Note>
      </>
    )
  if (id === 'networks')
    return (
      <>
        <Hero
          value={financial ? '85%' : `${d.chains.length} networks`}
          label={financial ? 'Of closing value on Ethereum' : 'Your time footprint across networks'}
        />
        <div className="screen-treemap">
          {(financial
            ? [
                { name: 'Ethereum', share: 85, value: '$113,000' },
                { name: 'Base', share: 15, value: '$20,000' }
              ]
            : d.chains
                .filter((c) => c.share !== null)
                .map((c) => ({ name: c.name, share: c.share!, value: `${c.days.toFixed(0)} vault-days` }))
          ).map((c, i) => (
            <div
              key={c.name}
              style={{
                flexGrow: c.share,
                background: i ? 'var(--screen-tint)' : 'var(--color-primary)',
                color: i ? 'var(--color-text-primary)' : 'white'
              }}
            >
              <strong>{c.share.toFixed(0)}%</strong>
              <b>{c.name}</b>
              <span>{c.value}</span>
            </div>
          ))}
        </div>
        <Note>
          {financial
            ? 'A closing-value snapshot, not average allocation or a measure of risk.'
            : 'Network area represents known vault-days, not financial allocation. Incomplete histories are excluded.'}
        </Note>
      </>
    )
  if (id === 'activity')
    return (
      <>
        <Hero value={`${d.activityTotal} indexed events`} label="Your activity across the year" />
        <MonthlyActivityChart months={d.months} end={payload.period.end} periodReturn={payload.return.pct} />
      </>
    )
  if (id === 'continuity')
    return (
      <>
        <Hero
          value={financial ? 'Duration × return' : 'Holding continuity'}
          label={
            financial
              ? 'How long you held versus how each vault performed'
              : 'Longest uninterrupted stretch as a share of time held'
          }
        />
        {financial ? (
          <div className="screen-scatter">
            <svg viewBox="0 0 600 210" role="img" aria-label="Holding days versus return">
              <path d="M40 15V175H580" stroke="currentColor" opacity=".3" fill="none" />
              <text x="42" y="12">
                Return %
              </text>
              <text x="450" y="202">
                Holding days →
              </text>
              {vs.map((x) => (
                <g key={x.name}>
                  <circle
                    cx={40 + (x.days / 365) * 520}
                    cy={175 - (x.returnPct / 12) * 150}
                    r="9"
                    fill="var(--color-primary)"
                  />
                  <text x={40 + (x.days / 365) * 520} y={159 - (x.returnPct / 12) * 150} textAnchor="middle">
                    {x.name} {signedPct(x.returnPct)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <Rows
            items={d.ranked.slice(page * 4, page * 4 + 4).map((x) => ({
              label: x.label,
              id: `${x.chainId}:${x.address}`,
              sub: x.isComplete ? `${x.heldDays.toFixed(0)} days held` : 'Incomplete history',
              value:
                x.isComplete && x.heldDays ? `${((x.longestStreakDays / x.heldDays) * 100).toFixed(0)}%` : 'Unknown',
              fraction: x.isComplete && x.heldDays ? x.longestStreakDays / x.heldDays : 0
            }))}
          />
        )}
        <Note>
          {financial
            ? 'Different holding periods; no annualization. These points do not establish that holding longer caused better returns.'
            : '100% means one uninterrupted stretch. Lower values can mean multiple holding stretches, not weaker conviction.'}
        </Note>
      </>
    )
  if (id === 'chapters')
    return (
      <>
        <Segments labels={['Holdings', 'Performance', 'Decisions']} active={selected} onSelect={setSelected} />
        <Hero
          value={
            [financial ? '4 vaults' : String(payload.vaults.length), result, `${d.activeMonths} active months`][
              selected
            ]!
          }
          label={['Where your portfolio lived', 'What the year delivered', 'When you made changes'][selected]!}
        />
        {selected === 1 ? (
          performance
        ) : selected === 0 ? (
          <Rows
            items={(financial ? vs : d.ranked).slice(0, 4).map((x) => ({
              label: 'name' in x ? x.name : x.label,
              id: 'name' in x ? x.name : `${x.chainId}:${x.address}`,
              value: 'earned' in x ? money(x.earned) : `${x.heldDays.toFixed(0)}d`,
              sub: 'earned' in x ? `${signedPct(x.returnPct)} return` : 'Days held'
            }))}
          />
        ) : (
          <Rows
            items={d.months
              .toSorted((x, y) => y.count - x.count)
              .slice(0, 3)
              .map((m) => ({ label: m.month, value: `${m.count} events`, sub: 'Indexed activity' }))}
          />
        )}
        <Note>
          {selected === 2
            ? 'Use a chapter button to move through the story. No scrolling, no one-stat filler.'
            : 'A denser chapter combines a result, supporting evidence and its interpretation.'}
        </Note>
      </>
    )
  if (id === 'allocation')
    return (
      <>
        <Hero value={money(a.closing)} label="Closing portfolio · up from $100,000" />
        <div className="screen-allocation">
          <svg viewBox="0 0 600 210" role="img" aria-label="Stacked vault USD allocation through the year">
            {['#0657f9', '#508dff', '#8db5ff', '#b9d0ff'].map((c, i) => (
              <path
                key={c}
                fill={c}
                d={
                  [
                    'M20 170L160 154L300 155L440 160L580 160V190H20Z',
                    'M20 120L160 100L300 110L440 100L580 105V160L440 160L300 155L160 154L20 170Z',
                    'M20 90L160 80L300 85L440 66L580 68V105L440 100L300 110L160 100L20 120Z',
                    'M20 90L160 80L300 50L440 33L580 25V68L440 66L300 85L160 80L20 90Z'
                  ][i]
                }
              />
            ))}
            <text x="20" y="15">
              USD value · schematic
            </text>
            <text x="20" y="207">
              Jan · $100k
            </text>
            <text x="580" y="207" textAnchor="end">
              Nov · $133k
            </text>
          </svg>
          <div className="screen-legend">
            {vs.map((x, i) => (
              <span key={x.name}>
                <i style={{ background: ['#0657f9', '#508dff', '#8db5ff', '#b9d0ff'][i] }} />
                {x.name}
              </span>
            ))}
          </div>
        </div>
        <Stats
          items={[
            { label: 'Largest closing allocation', value: 'USDC · 45%' },
            { label: 'New exposure', value: 'WBTC · 17%' }
          ]}
        />
        <Note>
          Illustrative shapes, not measured daily points. Growth in an area can reflect flows, prices or yield.
        </Note>
      </>
    )
  if (id === 'bridge')
    return (
      <>
        <Hero value={money(a.earnings)} label="Investment result · not $33,000 of profit" />
        <div className="screen-waterfall">
          {[
            { l: 'Opening', v: 100 },
            { l: 'Deposits', v: 40 },
            { l: 'Withdrawals', v: 15 },
            { l: 'Result', v: 8 },
            { l: 'Closing', v: 133 }
          ].map((x, i) => (
            <div key={x.l}>
              <b>
                {i === 2 ? '−' : i === 1 || i === 3 ? '+' : ''}${x.v}k
              </b>
              <i
                style={{ height: `${(x.v / 133) * 100}%`, background: i === 2 ? 'var(--screen-secondary)' : undefined }}
              />
              <span>{x.l}</span>
            </div>
          ))}
        </div>
        <Note>
          $100k + $40k − $15k + $8k = $133k. Gas of $184 was paid outside vault balances and is shown separately.
        </Note>
      </>
    )
  if (id === 'attribution')
    return (
      <>
        <Hero value={money(a.earnings)} label="Your dollar result, decomposed by vault" />
        <Rows
          items={vs.map((x) => ({
            label: x.name,
            value: money(x.earned),
            sub: `${((x.earned / a.earnings) * 100).toFixed(0)}% of dollar investment result`,
            fraction: x.earned / a.earnings
          }))}
        />
        <Note>
          Contributions sum to $8,000. USDC contributed the most dollars; WETH had the highest holding-period return.
          Those are different rankings.
        </Note>
      </>
    )
  if (id === 'moves')
    return (
      <>
        <Hero value="$22,000" label="Your largest illustrated capital addition" />
        <Rows
          items={[
            { label: 'Sep 03 · WBTC', sub: 'Deposit · new vault exposure', value: '+$22,000', fraction: 1 },
            {
              label: 'May 18 · USDS',
              sub: 'Deposit · increase existing position',
              value: '+$14,000',
              fraction: 14 / 22
            },
            { label: 'Oct 09 · USDS', sub: 'Withdrawal · reduce position', value: '−$10,600', fraction: 10.6 / 22 },
            { label: 'Mar 12 · WETH', sub: 'Deposit · increase existing position', value: '+$4,000', fraction: 4 / 22 }
          ]}
        />
        <Note>Priced transaction groups, not a count of transfer logs. Dates and amounts here are illustrative.</Note>
      </>
    )
  if (id === 'boundaries')
    return (
      <>
        <Hero value="Your allocation shifted." label="USDC: 60% → 45% · WBTC: 0% → 17%" />
        <div className="screen-paired">
          {vs.map((x) => (
            <div key={x.name}>
              <b>{x.name}</b>
              <span>
                Jan <i style={{ width: `${(x.opening / 100000) * 70}%` }} />
                {((x.opening / 100000) * 100).toFixed(0)}%
              </span>
              <span>
                Nov <i style={{ width: `${(x.closing / 133000) * 70}%` }} />
                {((x.closing / 133000) * 100).toFixed(0)}%
              </span>
            </div>
          ))}
        </div>
        <Note>
          Opening total $100k; closing total $133k. Weights change from flows and performance. WBTC’s opening value is a
          true zero in this fixture.
        </Note>
      </>
    )
  if (id === 'underlying')
    return (
      <>
        <Hero value="60% / 40%" label="Stablecoin versus volatile-asset exposure at close" />
        <div className="screen-exposure">
          <div style={{ flex: 60 }}>
            Stablecoins<strong>$80k</strong>
            <span>USDC + USDS</span>
          </div>
          <div style={{ flex: 40 }}>
            ETH + BTC<strong>$53k</strong>
            <span>WETH + WBTC</span>
          </div>
        </div>
        <Rows
          items={[
            { label: 'USDC', value: '45.1%', fraction: 60 / 133 },
            { label: 'USDS', value: '15.0%', fraction: 20 / 133 },
            { label: 'ETH', value: '22.6%', fraction: 30 / 133 },
            { label: 'BTC', value: '17.3%', fraction: 23 / 133 }
          ]}
        />
        <Note>
          Simplified hypothetical look-through; no leverage or strategy mixing. This is not a risk rating or inferred
          historical exposure.
        </Note>
      </>
    )
  if (id === 'cost')
    return (
      <>
        <Hero value={money(a.gas)} label="Transaction gas paid outside vault balances" />
        <Stats
          items={[
            { label: 'Transactions', value: '18' },
            { label: 'Median cost', value: '$6.40' },
            { label: 'Share of $8k result', value: '2.3%' }
          ]}
        />
        <Rows
          items={[
            { label: 'Ethereum', value: '$172', fraction: 172 / 184 },
            { label: 'Base', value: '$12', fraction: 12 / 184 }
          ]}
        />
        <div className="screen-callout">
          After external gas: <strong>{money(a.earnings - a.gas)}</strong>
        </div>
        <Note>
          Not net vault APY. Native gas prices valued at transaction time; no gas is deducted twice from the portfolio
          bridge.
        </Note>
      </>
    )
  if (id === 'benchmark')
    return (
      <>
        <Hero value="+2.6 pp" label="Illustrative return advantage versus matched assets" />
        <Lines
          series={[mockPath(7.8, 5.4), mockPath(5.2, 8.1)]}
          legend={['Portfolio · +7.8%', 'Matched assets · +5.2%']}
        />
        <Stats
          items={[
            { label: 'Portfolio drawdown', value: '−5.4%' },
            { label: 'Benchmark drawdown', value: '−8.1%' }
          ]}
        />
        <Note>
          Proposed benchmark: same cash-flow dates and underlying asset weights, held without vaults. Method requires
          validation before real use.
        </Note>
      </>
    )
  if (id === 'migrations')
    return (
      <>
        <Hero value="$6,000" label="Capital illustrated moving between vaults" />
        <div className="screen-migration">
          <div>
            <span>Previous vault</span>
            <strong>USDS v1</strong>
            <b>$6,000</b>
          </div>
          <span className="screen-arrow">→</span>
          <div>
            <span>Destination</span>
            <strong>USDS v2</strong>
            <b>$6,000</b>
          </div>
        </div>
        <Stats
          items={[
            { label: 'Illustrative date', value: 'Jun 18' },
            { label: 'Gap out of vaults', value: '1 block' },
            { label: 'External net flow', value: '$0' }
          ]}
        />
        <Note>
          A hypothetical internal migration within the USDS family. Does not add $6k to deposits or earnings. Production
          requires receipt-level links.
        </Note>
      </>
    )
  if (id === 'drivers')
    return (
      <>
        <Hero value={money(a.earnings)} label="Dollar result: yield plus underlying price effects" />
        <div className="screen-driver">
          <div style={{ flex: 53 }}>
            <strong>$5,300</strong>
            <span>Vault yield</span>
          </div>
          <div style={{ flex: 27 }}>
            <strong>$2,700</strong>
            <span>Asset prices</span>
          </div>
        </div>
        <Segments labels={['Stablecoins', 'ETH & BTC']} active={selected} onSelect={setSelected} />
        <Rows
          items={vs
            .filter((x) => (selected === 0 ? x.price === 0 : x.price !== 0))
            .map((x) => ({
              label: x.name,
              value: money(x.earned),
              sub: `Yield ${money(x.yield)} · price ${money(x.price)}`
            }))}
        />
        <Note>
          Illustrative additive dollar decomposition. WBTC’s −$200 yield component is deliberately visible; its price
          gain offsets it.
        </Note>
      </>
    )
  if (id === 'milestones')
    return (
      <>
        <Hero value="$133,000" label="Illustrated year-to-date closing high" />
        <Lines
          series={[mockPath(33, 8)]}
          labels={['Jan · $100k', 'Nov · $133k']}
          legend={['Schematic balance change (%)']}
        />
        <Rows
          items={[
            { label: '$110k · May', value: 'Crossed', sub: 'Deposit-driven crossing' },
            { label: '$125k · September', value: 'Crossed', sub: 'New capital plus price change' },
            { label: '$133k · November', value: 'Closing high', sub: 'Not a return percentage' }
          ]}
        />
        <Note>
          $33k balance growth includes $25k net added capital. Milestones celebrate balance changes without calling them
          profit.
        </Note>
      </>
    )
  if (id === 'letter')
    return (
      <>
        <Hero value="Your year, explained." label="An evidence-led letter, not a personality label" />
        <div className="screen-letter">
          <p>
            You started with <b>$100,000</b> and ended with <b>$133,000</b>. Of that $33,000 change,{' '}
            <b>$25,000 was new net capital</b> and <b>$8,000 was investment result</b>.
          </p>
          <p>
            <b>USDC</b> contributed the most dollars: $3,200. <b>WETH</b> had the highest holding-period return at
            +8.9%. Those tell different stories.
          </p>
          <p>
            The portfolio’s Growth Index rose <b>7.8%</b>, with a largest daily peak-to-trough decline of <b>5.4%</b>.
            Your return path deserves as much attention as the finish.
          </p>
        </div>
        <Note>
          Every number comes from the same fictional fixture. A real letter needs reconciled accounting, not inferred
          intent.
        </Note>
      </>
    )
  if (id === 'vault-detail')
    return (
      <>
        <Segments labels={vs.map((x) => x.name)} active={selected} onSelect={setSelected} />
        <Hero value={signedPct(v.returnPct)} label={`${v.name} · ${v.days}-day holding-period return`} />
        <Lines
          series={[mockPath(v.returnPct, -v.drawdown), mockPath(v.benchmark, v.benchmark ? -v.drawdown : 0)]}
          legend={[`${v.name} vault`, `Underlying · ${signedPct(v.benchmark)}`]}
        />
        <Stats
          items={[
            { label: 'Investment result', value: money(v.earned) },
            { label: 'Worst drawdown', value: signedPct(v.drawdown) },
            { label: 'Closing value', value: money(v.closing) }
          ]}
        />
        <Note>
          {money(v.opening)} opening {v.deposits < v.withdrawals ? '−' : '+'}{' '}
          {money(Math.abs(v.deposits - v.withdrawals))} net flow + {money(v.earned)} result = {money(v.closing)}{' '}
          closing. Return is not annualized.
        </Note>
      </>
    )
  return (
    <>
      <Segments labels={['Return', 'Dollar result', 'Drawdown']} active={selected} onSelect={setSelected} />
      <Hero
        value={['WETH · +8.9%', 'USDC · $3,200', 'USDC · −0.1%'][selected]!}
        label={
          ['Highest holding-period return', 'Largest dollar contribution', 'Smallest illustrated drawdown'][selected]!
        }
      />
      <Rows
        items={vs
          .toSorted((x, y) =>
            selected === 0 ? y.returnPct - x.returnPct : selected === 1 ? y.earned - x.earned : y.drawdown - x.drawdown
          )
          .map((x) => ({
            label: x.name,
            sub: `${x.days} days · ${money(x.closing)} at close`,
            value: selected === 0 ? signedPct(x.returnPct) : selected === 1 ? money(x.earned) : signedPct(x.drawdown),
            fraction: selected === 0 ? x.returnPct / 10 : selected === 1 ? x.earned / 3200 : Math.abs(x.drawdown) / 13,
            negative: selected === 2
          }))}
      />
      <Note>
        Different winners answer different questions. Holding periods differ, so this is not a like-for-like APY league
        table.
      </Note>
    </>
  )
}

export function ScreenGallery({ address, initialView }: { address?: string; initialView?: string }) {
  const [index, setIndex] = useState(
    Math.max(
      0,
      screenIdeas.findIndex((x) => x[0] === initialView)
    )
  )
  const [source, setSource] = useState(address ? 'live' : 'mock')
  const idea = screenIdeas[index]!
  const live = source === 'live' && Boolean(address)
  const query = useQuery({
    queryKey: ['wrapped-screen-gallery', address],
    enabled: live,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/recap?address=${encodeURIComponent(address!)}&year=2026`, {
        signal,
        cache: 'no-store'
      })
      if (!response.ok) throw new Error('Wallet data could not be loaded. Retry or select fictional data.')
      return parseWrapped(await response.json())
    },
    retry: false
  })
  const performanceQuery = useQuery({
    queryKey: ['wrapped-live-performance', address],
    enabled: live && Boolean(query.data),
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/performance?address=${encodeURIComponent(address!)}`, {
        signal,
        cache: 'no-store'
      })
      if (!response.ok)
        throw new Error('Performance sources could not be loaded. Existing recap data is still available.')
      return parseLivePerformance(await response.json())
    },
    retry: false
  })
  // Subscribe to keyboard navigation; button and select interactions keep their native key behavior.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('button,select,input,a')) return
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault()
        setIndex((i) => Math.min(screenIdeas.length - 1, i + 1))
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  return (
    <div className="screen-gallery">
      <header className="screen-header">
        <Link href={address ? `/?address=${address}` : '/'}>← Wrapped</Link>
        <span>Performance lab</span>
      </header>
      <div className="screen-toolbar">
        <label className="screen-view-label">
          View{' '}
          <select aria-label="Choose mockup" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {screenIdeas.map((x, i) => (
              <option key={x[0]} value={i}>
                {String(i + 1).padStart(2, '0')} · {x[1]}
              </option>
            ))}
          </select>
        </label>
        {address && (
          <select aria-label="Data source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="mock">Fictional</option>
            <option value="live">This wallet</option>
          </select>
        )}
      </div>
      <main className={`screen-stage${live ? ' screen-stage-live' : ''}`}>
        {!live && <div className="screen-provenance">FICTIONAL FINANCIAL MOCKUP · JAN–NOV 2026</div>}
        <div className="screen-title">
          <h1>{idea[1]}</h1>
          <p>{idea[2]}</p>
        </div>
        {live && query.isPending ? (
          <div className="screen-loading" role="status">
            Loading existing holdings…
          </div>
        ) : live && query.isError ? (
          <div className="screen-loading" role="alert">
            <p>{query.error.message}</p>
            <button type="button" onClick={() => query.refetch()}>
              Retry
            </button>
          </div>
        ) : (
          <div className="screen-content" data-view={idea[0]}>
            {live && query.data ? (
              <LivePerformanceScreen
                key={idea[0]}
                id={idea[0]}
                payload={query.data}
                performance={performanceQuery.data}
                loading={performanceQuery.isPending}
                error={performanceQuery.error?.message}
                retry={() => performanceQuery.refetch()}
                fallback={<MockScreen id={idea[0]} payload={query.data} fictional={false} />}
              />
            ) : (
              <MockScreen key={idea[0]} id={idea[0]} payload={experimentScenario(demo, 'explorer')} fictional />
            )}
          </div>
        )}
        {!live && (
          <div className="screen-method">
            {mockNeeds[idea[0]] ??
              'Illustrative financial data. Existing backend does not yet provide these dollar/per-vault performance metrics.'}
          </div>
        )}
      </main>
      <footer className="screen-footer">
        <button
          type="button"
          aria-label="Previous mockup"
          disabled={index === 0}
          onClick={() => setIndex((i) => i - 1)}
        >
          ←
        </button>
        <span aria-live="polite">
          {String(index + 1).padStart(2, '0')} / {screenIdeas.length}
          <small>
            {index < 6
              ? 'Existing direction'
              : index < 18 || idea[0] === 'sankey'
                ? 'New direction'
                : 'Vault performance'}
          </small>
        </span>
        <button
          type="button"
          aria-label="Next mockup"
          disabled={index === screenIdeas.length - 1}
          onClick={() => setIndex((i) => i + 1)}
        >
          →
        </button>
      </footer>
    </div>
  )
}
