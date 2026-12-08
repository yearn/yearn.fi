import { shortAddress, type TCard } from '@wrapped/lib/cards'
import { governanceBallotRows } from '@wrapped/lib/governanceBallots'
import { dollars, governanceRewardUsd } from '@wrapped/lib/highlights'
import { contributionArea, type TStackedTimeline } from '@wrapped/lib/portfolioBreakdown'
import { createBundleShareUrl, type TBundleSnapshot } from '@yearn/wallet-ui/portfolioBundles'
import { type TWrappedGovernance, UPYFI_PER_YFI } from '@yearn/wrapped-contract'
import { CONTRIBUTION_COLORS } from '@yearn/wrapped-contract/growth-contributions'
import { type PointerEvent, useEffect, useId, useState } from 'react'

const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function GovernanceBalances({ data }: { data: TWrappedGovernance }) {
  const positions = data.symbols
    .map((symbol, index) => ({ symbol, index }))
    .filter(({ index }) => data.snapshots.some(({ values }) => (values[index] ?? 0) > 0))
  const [active, setActive] = useState<number | null>(null)
  const id = useId()
  if (!positions.length) return <p>No governance balances to chart for this period.</p>

  const last = data.snapshots.length - 1
  const snapshots = data.snapshots.map(({ date, values }) => {
    const point: TStackedTimeline['data'][number] = { date, stackBands: {} }
    let total = 0
    for (const { symbol, index } of positions) {
      const native = values[index]
      if (native == null) continue
      // Migrated veYFI snapshots already contain the underlying locked YFI principal.
      const yfi = symbol === 'upYFI' ? native / UPYFI_PER_YFI : native
      point[symbol] = yfi
      point.stackBands[symbol] = [total, total + yfi]
      total += yfi
    }
    return { point, total }
  })
  const points = snapshots.map(({ point }) => point)
  const { point: snapshot, total } = snapshots[active ?? last]
  const knownPositions = Object.keys(snapshot.stackBands).length
  const incomplete = data.snapshots[active ?? last].values.some((value) => value === null)
  const max = Math.max(...snapshots.map(({ total }) => total))
  const x = 15 + (570 * (active ?? last)) / Math.max(1, last)
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    setActive(Math.round(Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)) * last))
  }
  return (
    <div className="screen-lines performance-timeline timeline-polished">
      <input
        type="range"
        className="sr-only governance-snapshot"
        aria-label="Governance balance snapshot"
        aria-describedby={id + '-balances'}
        aria-valuetext={snapshot.date}
        min={0}
        max={last}
        value={active ?? last}
        onChange={(event) => setActive(event.currentTarget.valueAsNumber)}
        onBlur={() => setActive(null)}
      />
      <svg
        viewBox="15 20 570 130"
        preserveAspectRatio="none"
        role="img"
        aria-label="Stacked governance balances in YFI equivalents"
        aria-describedby={id + '-balances'}
        onPointerDown={inspect}
        onPointerMove={inspect}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null)
        }}
      >
        <defs>
          <clipPath id={id}>
            <rect className="timeline-reveal" x="14" y="18" width="572" height="134" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id})`}>
          {positions.map(({ symbol, index }) => (
            <path
              key={symbol}
              d={contributionArea(points, symbol, [0, max], true)}
              fill={CONTRIBUTION_COLORS[index % CONTRIBUTION_COLORS.length]}
              fillOpacity=".45"
              stroke={CONTRIBUTION_COLORS[index % CONTRIBUTION_COLORS.length]}
              strokeWidth="1.25"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
        {active !== null && (
          <line x1={x} x2={x} y1="20" y2="150" stroke="currentColor" opacity=".45" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <div className="timeline-dates">
        <time>{data.snapshots[0].date}</time>
        <time>{data.snapshots[last].date}</time>
      </div>
      <div className="monthly-activity-details" id={id + '-balances'}>
        <div className="monthly-detail-period">
          <strong>Balances in YFI equivalents</strong>
          <time>{snapshot.date}</time>
        </div>
        <dl className="monthly-detail-stats governance-balance-legend">
          <div>
            <dt>{incomplete ? 'Known total' : 'Total'}</dt>
            <dd>
              {knownPositions ? total.toLocaleString('en', { maximumSignificantDigits: 6 }) + ' YFI' : 'Unavailable'}
            </dd>
          </div>
          {positions.map(({ symbol, index }) => (
            <div key={symbol}>
              <dt>
                <i style={{ backgroundColor: CONTRIBUTION_COLORS[index % CONTRIBUTION_COLORS.length] }} />
                {symbol}
              </dt>
              <dd>
                {typeof snapshot[symbol] === 'number'
                  ? snapshot[symbol].toLocaleString('en', { maximumSignificantDigits: 6 })
                  : 'Unavailable'}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

function GovernanceRewards({
  data,
  wallet,
  bundle
}: {
  data: TWrappedGovernance
  wallet: string
  bundle?: TBundleSnapshot
}) {
  const claimUrl = new URL(bundle ? createBundleShareUrl('https://yearn.fi', bundle) : 'https://yearn.fi/portfolio')
  if (!bundle) claimUrl.searchParams.set('wallet', wallet)
  claimUrl.searchParams.set('tab', 'claim-rewards')
  const rows = [
    { label: 'Earned during the recap year', value: governanceRewardUsd(data.rewards, data.rewardSharePriceUsd) },
    { label: 'Claimed', value: governanceRewardUsd(data.rewardBreakdown?.claimed, data.rewardSharePriceUsd) },
    {
      label: 'Yet to be claimed',
      value: governanceRewardUsd(data.rewardBreakdown?.unclaimed, data.rewardSharePriceUsd),
      claimUrl: (data.rewardBreakdown?.unclaimed ?? 0) > 0 ? claimUrl.href : undefined
    }
  ]
  const duration = 320
  const sequenceDuration = duration * rows.length
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (data.rewards === null) return
    setElapsed(0)
    const start = performance.now()
    const animate = (now: number) => {
      const time = Math.max(0, now - start)
      setElapsed(time)
      if (time < sequenceDuration) frame = requestAnimationFrame(animate)
    }
    let frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [
    data.rewards,
    data.rewardBreakdown?.claimed,
    data.rewardBreakdown?.unclaimed,
    data.rewardSharePriceUsd,
    sequenceDuration
  ])
  return (
    <div className="governance-reward">
      {data.rewards === null ? (
        <p>Reward history is unavailable.</p>
      ) : (
        <dl>
          {rows.map(({ label, value, claimUrl }, index) => {
            const time = elapsed - index * duration
            const progress = Math.min(1, Math.max(0, time / duration))
            const final = value == null ? 'Unavailable' : dollars(value)
            return (
              <div key={label} style={{ opacity: Math.min(1, Math.max(0, time / 80)) }}>
                <dt>{label}</dt>
                <dd>
                  <span className="sr-only">{final}</span>
                  <span aria-hidden="true" className="reward-size">
                    {final}
                  </span>
                  <span aria-hidden="true">{value == null ? final : dollars(value * (1 - (1 - progress) ** 2))}</span>
                </dd>
                {claimUrl && (
                  <dd className="governance-reward-claim">
                    <a href={claimUrl} target="_blank" rel="noopener noreferrer">
                      Claim now
                    </a>
                  </dd>
                )}
              </div>
            )
          })}
        </dl>
      )}
    </div>
  )
}

function proposalResult(status?: string) {
  if (!status) return 'Unavailable'
  if (status === 'EXECUTED' || status === 'PASSED') return 'Passed'
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase().replaceAll('_', ' ')
}

function GovernanceVotes({ ballots, isBundle }: { ballots: TWrappedGovernance['ballots']; isBundle: boolean }) {
  if (!ballots?.length) {
    return <p>{ballots === null ? 'Voting history is unavailable.' : 'No Yearn proposal votes during this recap.'}</p>
  }
  const rows = governanceBallotRows(ballots, isBundle).map(({ ballot, key, voters, split }) => ({
    key,
    date: day.format(new Date(ballot.timestamp * 1000)),
    title: ballot.title ?? 'Proposal #' + ballot.proposal,
    href: 'https://etherscan.io/tx/' + ballot.tx,
    voters,
    vote: split
      ? 'Split'
      : ballot.yesPct === 100
        ? 'Yea'
        : ballot.yesPct === 0
          ? 'Nay'
          : ballot.yesPct + '% yea · ' + (100 - ballot.yesPct) + '% nay',
    result: proposalResult(ballot.status)
  }))
  return (
    <ul className="governance-vote-cards" aria-label="Yearn proposal votes">
      {rows.map(({ key, date, title, href, voters, vote, result }) => (
        <li key={key}>
          <a href={href} target="_blank" rel="noreferrer">
            {title} ↗
          </a>
          <div className="governance-vote-details">
            <span>{date}</span>
            {isBundle && (
              <span className="governance-vote-voters">
                <span className="sr-only">Voters: </span>
                {voters.map((wallet) => (
                  <span key={wallet} title={wallet}>
                    {shortAddress(wallet)}
                  </span>
                ))}
              </span>
            )}
            <strong>
              <span className="sr-only">Vote: </span>
              {vote}
            </strong>
            <span>
              <span className="sr-only">Result: </span>
              {result}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function GovernanceSlide({
  card,
  data,
  bundle,
  wallet
}: {
  card: TCard
  data: TWrappedGovernance
  bundle?: TBundleSnapshot
  wallet: string
}) {
  return (
    <>
      <header className="story-visual-title">
        <h1>{card.title}</h1>
      </header>
      <section
        className={card.id === 'governance-votes' ? 'governance-panel' : 'screen-content'}
        data-view={card.id === 'governance-balances' ? 'balance' : undefined}
        aria-label={card.title}
      >
        {card.id === 'governance-balances' ? (
          <GovernanceBalances data={data} />
        ) : card.id === 'governance-rewards' ? (
          <GovernanceRewards data={data} wallet={wallet} bundle={bundle} />
        ) : (
          <GovernanceVotes ballots={data.ballots} isBundle={Boolean(bundle)} />
        )}
      </section>
    </>
  )
}
