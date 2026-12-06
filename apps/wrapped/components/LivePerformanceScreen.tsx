'use client'

import { AllocationSankey } from '@wrapped/components/AllocationSankey'
import { PerformanceTimeline as Timeline } from '@wrapped/components/PerformanceTimeline'
import { Hero, Note, Rows, Segments, Stats } from '@wrapped/components/ScreenPrimitives'
import { VaultMarquee } from '@wrapped/components/VaultMarquee'
import { portfolioSankeyFrames, portfolioSankeyTimeline } from '@wrapped/lib/allocationSankey'
import { explorePortfolio, percent } from '@wrapped/lib/experiments'
import { money } from '@wrapped/lib/performanceMockups'
import type { TLivePerformance, TWrapped } from '@yearn/wrapped-contract'
import { useState } from 'react'

const key = (v: { chainId: number; address: string }) => `${v.chainId}:${v.address.toLowerCase()}`
const usd = (value: number | null | undefined) =>
  value == null
    ? 'Unavailable'
    : Math.abs(value) > 0 && Math.abs(value) < 0.01
      ? `${value < 0 ? '−' : ''}<$0.01`
      : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)
const pp = (value: number | null) =>
  value === null
    ? 'Unavailable'
    : `${value >= 0 ? '+' : '−'}${Math.abs(value) > 0 && Math.abs(value) < 0.001 ? '<0.001' : Math.abs(value).toFixed(3)} pp`
export function LivePerformanceScreen({
  id,
  payload,
  performance: p,
  loading,
  error,
  retry,
  fallback
}: {
  id: string
  payload: TWrapped
  performance?: TLivePerformance
  loading: boolean
  error?: string
  retry: () => void
  fallback: React.ReactNode
}) {
  const [selected, setSelected] = useState(0)
  const [page, setPage] = useState(0)
  const [mode, setMode] = useState(0)
  if (id === 'vaults') return <VaultMarquee payload={payload} performance={p} loading={loading} />
  if (['activity', 'continuity', 'chapters'].includes(id)) return <>{fallback}</>
  if (!p)
    return (
      <>
        <Hero
          value={loading ? 'Loading live sources…' : 'Live sources unavailable'}
          label={
            loading
              ? 'Reading dated balances and vault performance from Yearn'
              : (error ?? 'No fictional values are substituted.')
          }
        />
        {!loading && (
          <button type="button" onClick={retry}>
            Retry performance data
          </button>
        )}
        <Note>Your existing recap remains available in Portfolio brief, Decision calendar and Holding patterns.</Note>
      </>
    )
  if (id === 'sankey')
    return (
      <AllocationSankey
        frames={portfolioSankeyFrames(p.snapshots, payload.coverage.chains)}
        allocationTimeline={portfolioSankeyTimeline(p.snapshots, payload.coverage.chains)}
      />
    )
  const d = explorePortfolio(payload)
  const opening = p.snapshots.find((s) => s.date === '2025-12-31')
  const closing = p.snapshots.find((s) => s.date === p.end)
  const change = opening?.totalUsd != null && closing?.totalUsd != null ? closing.totalUsd - opening.totalUsd : null
  const families = payload.vaults.map((v) => ({
    ...v,
    family: p.families.find((f) => key(f) === key(v)),
    closing: closing?.vaults.find((x) => key(x) === key(v))?.usd ?? null
  }))
  const returned = families.filter((v) => v.family?.returnPct != null)
  const selection = families[selected % families.length]
  const family = selection?.family
  const coverage = `${returned.length} of ${families.length} recap vaults have returned performance series.`
  const missing = p.issues.length > 0 ? `${p.issues.length} source/coverage notices. ` : ''
  const pages = (count: number, pageSize = 4) =>
    count > pageSize ? (
      <Segments
        labels={Array.from({ length: Math.ceil(count / pageSize) }, (_, i) => String(i + 1))}
        active={Math.min(page, Math.ceil(count / pageSize) - 1)}
        onSelect={setPage}
      />
    ) : null
  const rowPage = <T,>(items: T[], pageSize = 4) =>
    items.slice(
      Math.min(page, Math.max(0, Math.ceil(items.length / pageSize) - 1)) * pageSize,
      Math.min(page, Math.max(0, Math.ceil(items.length / pageSize) - 1)) * pageSize + pageSize
    )
  const performanceRows = (kind: number) => {
    const list = returned.toSorted((a, b) =>
      kind === 0
        ? b.family!.returnPct! - a.family!.returnPct!
        : kind === 1
          ? (b.family!.contributionPp ?? -Infinity) - (a.family!.contributionPp ?? -Infinity)
          : (b.family!.drawdown ?? -Infinity) - (a.family!.drawdown ?? -Infinity)
    )
    return (
      <>
        <Rows
          items={rowPage(list, 3).map((v) => ({
            id: key(v),
            label: v.label,
            value:
              kind === 0
                ? percent(v.family!.returnPct)
                : kind === 1
                  ? pp(v.family!.contributionPp)
                  : percent(v.family!.drawdown),
            sub: `${payload.coverage.chains.find((c) => c.id === v.chainId)?.name ?? v.chainId} · ${v.family!.baselineDate} → ${v.family!.endDate}`
          }))}
        />
        {pages(list.length, 3)}
      </>
    )
  }
  if (id === 'brief')
    return (
      <>
        <Hero value={percent(payload.return.pct)} label="Calendar-year portfolio Growth Index return" />
        <Timeline unit="index" points={payload.return.points} baselineDate={payload.return.baselineDate} interactive />
      </>
    )
  if (id === 'vault-detail')
    return (
      <>
        <select
          className="live-vault-select"
          aria-label="Select live vault"
          value={selected}
          onChange={(e) => setSelected(Number(e.target.value))}
        >
          {families.map((v, i) => (
            <option key={key(v)} value={i}>
              {v.label} · {payload.coverage.chains.find((c) => c.id === v.chainId)?.name ?? v.chainId} ·{' '}
              {v.address.slice(-4)}
            </option>
          ))}
        </select>
        <Hero
          value={percent(family?.returnPct ?? null)}
          label={`${selection?.label ?? 'Vault'} · observed held-interval Growth Index change`}
        />
        {family?.points.length ? (
          <Timeline points={family.points} unit="index" />
        ) : (
          <Note>This vault is absent from the compact performance response. Missing return is not zero.</Note>
        )}
        <Stats
          items={[
            { label: 'Worst observed drawdown', value: percent(family?.drawdown ?? null) },
            { label: 'Portfolio index contribution', value: pp(family?.contributionPp ?? null) },
            { label: 'Value at cutoff', value: usd(selection?.closing) }
          ]}
        />
        <Note>
          {family?.baselineDate ? `${family.baselineDate} → ${family.endDate}. ` : ''}Protocol share-price performance
          only; no underlying price benchmark or USD earnings inferred. Gaps mark closed periods.
        </Note>
      </>
    )
  if (id === 'vault-compare')
    return (
      <>
        <Segments
          labels={['Return', 'Index contribution', 'Drawdown']}
          active={mode}
          onSelect={(i) => {
            setMode(i)
            setPage(0)
          }}
        />
        <Hero
          value={mode === 1 ? 'Portfolio impact' : 'Vault performance'}
          label={
            mode === 1
              ? 'Contribution to the annual portfolio index, in percentage points'
              : 'Protocol performance, not personal USD earnings'
          }
        />
        {performanceRows(mode)}
        <Note>
          {returned.length}/{families.length} families returned. Different held periods. Contributions are percentage
          points, not dollars.
        </Note>
      </>
    )
  if (id === 'attribution')
    return (
      <>
        <Hero
          value={percent(payload.return.pct)}
          label="Annual portfolio index change · contribution by returned family"
        />
        {performanceRows(1)}
        <Note>
          {coverage} Contributions use the Dec 31 portfolio-index baseline. The compact subset need not sum to the full
          return; no dollar attribution is claimed.
        </Note>
      </>
    )
  if (id === 'networks') {
    const chains = payload.coverage.chains.map((c) => ({
      ...c,
      usd: closing?.vaults.filter((v) => v.chainId === c.id).reduce((s, v) => s + (v.usd ?? 0), 0) ?? null
    }))
    return (
      <>
        <Hero value={usd(closing?.totalUsd)} label={`Closing USD footprint · ${p.end}`} />
        {closing?.complete && closing.totalUsd !== null && closing.totalUsd > 0 ? (
          <div className="screen-treemap">
            {chains
              .filter((c) => c.usd !== null && c.usd > 0)
              .map((c, i) => (
                <div
                  key={c.id}
                  style={{
                    flexGrow: c.usd!,
                    background: i ? 'var(--screen-tint)' : 'var(--color-primary)',
                    color: i ? 'var(--color-text-primary)' : 'white'
                  }}
                >
                  <strong>{((c.usd! / closing.totalUsd!) * 100).toFixed(1)}%</strong>
                  <b>{c.name}</b>
                  <span>{usd(c.usd)}</span>
                </div>
              ))}
          </div>
        ) : (
          <Note>Complete closing valuations are unavailable. A partial total is not shown as the whole portfolio.</Note>
        )}
        <Note>
          Actual per-vault USD valuations grouped by network at the settled cutoff. A snapshot, not average annual
          allocation or a risk score.
        </Note>
      </>
    )
  }
  if (id === 'allocation') {
    const ranked = closing?.vaults.toSorted((a, b) => (b.usd ?? 0) - (a.usd ?? 0)).slice(0, 3) ?? []
    const colors = ['#0657f9', '#508dff', '#8db5ff', '#b9d0ff']
    const maximum = Math.max(1, ...p.snapshots.map((s) => s.totalUsd ?? 0))
    return (
      <>
        <Hero value={usd(closing?.totalUsd)} label="Actual dated allocation snapshots" />
        <div className="live-snapshots">
          {p.snapshots.map((s) => (
            <div key={s.date}>
              <strong>{usd(s.totalUsd)}</strong>
              <div className="live-snapshot-bar">
                {s.complete && s.totalUsd !== null ? (
                  [
                    ...ranked.map((v) => s.vaults.find((x) => key(x) === key(v))?.usd ?? 0),
                    Math.max(
                      0,
                      s.totalUsd -
                        ranked.reduce((sum, v) => sum + (s.vaults.find((x) => key(x) === key(v))?.usd ?? 0), 0)
                    )
                  ].map((amount, i) => (
                    <i key={colors[i]} style={{ height: `${(amount / maximum) * 100}%`, background: colors[i] }} />
                  ))
                ) : (
                  <span>Incomplete</span>
                )}
              </div>
              <small>{s.date}</small>
            </div>
          ))}
        </div>
        <div className="screen-legend">
          {[...ranked.map((v) => v.label), 'Other'].map((label, i) => (
            <span key={`${label}:${colors[i]}`}>
              <i style={{ background: colors[i] }} />
              {label}
            </span>
          ))}
        </div>
        <Note>
          Dec 31, Jun 30 and the cutoff. No interpolation between snapshots. {missing}Dollar changes include deposits,
          withdrawals, yield and prices.
        </Note>
      </>
    )
  }
  if (id === 'boundaries') {
    const rows = families.map((v) => {
      const first = opening?.vaults.find((x) => key(x) === key(v))
      const last = closing?.vaults.find((x) => key(x) === key(v))
      const start = opening?.complete ? (first?.usd ?? 0) : null
      const end = closing?.complete ? (last?.usd ?? 0) : null
      return { id: key(v), label: v.label, value: usd(end), sub: `Dec 31 ${usd(start)} → ${p.end} ${usd(end)}` }
    })
    return (
      <>
        <Hero
          value={`${usd(opening?.totalUsd)} → ${usd(closing?.totalUsd)}`}
          label="Opening versus closing vault values"
        />
        <Rows items={rowPage(rows)} />
        {pages(rows.length)}
        <Note>
          Zero is shown only when a complete snapshot has no position. Changes are not earnings. Different dates use
          their historical prices.
        </Note>
      </>
    )
  }
  if (id === 'bridge')
    return (
      <>
        <Hero value={usd(change)} label="Balance change · annual earnings unavailable" />
        <Timeline points={p.balance} />
        <Stats
          items={[
            { label: 'Opening · Dec 31', value: usd(opening?.totalUsd) },
            { label: 'Closing', value: usd(closing?.totalUsd) }
          ]}
        />
        <Note>
          The existing engine has not reconciled annual net flows and earnings for this screen. We cannot split this
          change into deposits, withdrawals and investment profit.
          {p.balance.some((point) => point.coverage === 'partial') && ' Dashed line shows partial balances.'}
        </Note>
      </>
    )
  if (id === 'milestones') {
    const known = p.balance.filter(
      (point): point is typeof point & { value: number } => point.value !== null && point.coverage !== 'partial'
    )
    const highest = known.toSorted((a, b) => b.value - a.value)[0]
    const thresholds = [100, 1000, 10000, 100000]
      .map((t) => ({ threshold: t, first: known.find((x) => x.value >= t) }))
      .filter((x) => x.first)
      .slice(-3)
    return (
      <>
        <Hero
          value={usd(highest?.value)}
          label={`Highest complete observed balance · ${highest?.date ?? 'unavailable'}`}
        />
        <Timeline points={p.balance} />
        <Rows
          items={thresholds.map((x) => ({
            label: money(x.threshold),
            value: x.first!.date,
            sub: 'First observed at/above in 2026; may already have been held at opening'
          }))}
        />
        <Note>
          Not a performance return. Crossings may reflect capital flows or price moves.{' '}
          {known.length < p.balance.length
            ? 'The peak covers complete observations only. Dashed line shows any partial balances.'
            : 'All returned observations have complete coverage.'}
        </Note>
      </>
    )
  }
  if (id === 'letter')
    return (
      <>
        <Hero
          value={
            payload.address.toLowerCase() === '0x5b0d3243c78fb9d4ac035fb2384ffdf7a9ef6396'
              ? 'Galloway’s observed year'
              : 'Your observed year'
          }
          label={`Yearn holdings · January 1 to ${p.end}`}
        />
        <div className="screen-letter">
          <p>
            Your portfolio Growth Index changed <b>{percent(payload.return.pct)}</b>. You held{' '}
            <b>{payload.vaults.length} vault families</b>, with <b>{d.retained} still held</b> at the cutoff.
          </p>
          <p>
            The settled opening value was <b>{usd(opening?.totalUsd)}</b> and closing value{' '}
            <b>{usd(closing?.totalUsd)}</b>. Their difference is <b>not a measure of profit</b>.
          </p>
          <p>
            Your indexed history contains <b>{d.activityTotal} events</b> across <b>{d.activeMonths} active months</b>.
            Per-vault performance is available for{' '}
            <b>
              {returned.length} of {families.length}
            </b>{' '}
            families.
          </p>
        </div>
        <Note>
          Annual USD earnings and underlying-price effects are not inferred from lifetime growth totals. {missing}
        </Note>
      </>
    )
  const reasons: Record<string, string> = {
    moves:
      'The existing recap counts events but does not provide reconciled, historically priced transactions. A largest-dollar-move ranking would be unsupported.',
    underlying:
      'Historical strategy and underlying-asset weights are not available in these sources. Vault labels alone cannot establish look-through exposure.',
    cost: 'Gas receipts with historical native-token prices are not part of this data feed. No gas total or after-cost earnings can be calculated.',
    benchmark:
      'An asset-matched benchmark needs agreed weight and rebalancing rules. Protocol return alone cannot establish outperformance.',
    migrations:
      'We have not verified receipt-linked migrations. Nearby transfers are not proof of capital moving between these vaults.',
    drivers:
      'Annual yield-versus-underlying-price decomposition is not reconciled. Lifetime USD growth cannot be relabeled as annual earnings.'
  }
  return (
    <>
      <Hero value="Not available yet" label="This view has no verified source for this wallet" />
      <div className="screen-unavailable">
        <p>{reasons[id] ?? 'The required accounting is not available.'}</p>
        <Stats
          items={[
            { label: 'Verified portfolio return', value: percent(payload.return.pct) },
            { label: 'Closing value', value: usd(closing?.totalUsd) }
          ]}
        />
      </div>
      <Note>
        No fictional numbers are substituted. Use the data-source selector to compare the clearly labeled design mockup.
      </Note>
    </>
  )
}
