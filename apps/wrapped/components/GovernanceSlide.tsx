import { PerformanceTimeline } from '@wrapped/components/PerformanceTimeline'
import { shortAddress, type TCard } from '@wrapped/lib/cards'
import type { TWrappedGovernance } from '@yearn/wrapped-contract'
import { useState } from 'react'

const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function GovernanceBalances({ data }: { data: TWrappedGovernance }) {
  const positions = data.symbols
    .map((symbol, index) => ({ symbol, index }))
    .filter(({ index }) => data.snapshots.some(({ values }) => (values[index] ?? 0) > 0))
  const [selected, setSelected] = useState(positions[0]?.index ?? 0)
  const symbol = data.symbols[selected]
  return (
    <>
      {positions.length > 1 && (
        <div className="governance-options" aria-label="Governance position">
          {positions.map(({ index, symbol }) => (
            <button type="button" key={symbol} aria-pressed={index === selected} onClick={() => setSelected(index)}>
              {symbol}
            </button>
          ))}
        </div>
      )}
      <PerformanceTimeline
        key={symbol}
        tokenSymbol={symbol}
        interactive
        points={data.snapshots.map(({ date, values }) => ({ date, value: values[selected] ?? null }))}
      />
    </>
  )
}

export function GovernanceSlide({ card, data, bundle }: { card: TCard; data: TWrappedGovernance; bundle: boolean }) {
  return (
    <>
      <header className="recap-heading">
        <h1>{card.title}</h1>
      </header>
      <section
        className={card.id === 'governance-balances' ? 'screen-content' : 'governance-panel'}
        data-view={card.id === 'governance-balances' ? 'balance' : undefined}
        aria-label={card.title}
      >
        {card.id === 'governance-balances' ? (
          <GovernanceBalances data={data} />
        ) : card.id === 'governance-rewards' ? (
          <div className="governance-reward">
            <strong>
              {data.rewards === null
                ? 'Unavailable'
                : new Intl.NumberFormat('en', { maximumFractionDigits: 6 }).format(data.rewards) + ' USDC-1'}
            </strong>
            <p>{card.line}</p>
          </div>
        ) : data.ballots?.length ? (
          <table>
            <caption>
              {data.ballots.length} {data.ballots.length === 1 ? 'ballot' : 'ballots'} cast
            </caption>
            <thead>
              <tr>
                <th>Date</th>
                <th>Yearn proposal</th>
                {bundle && <th>Voter</th>}
                <th>Vote</th>
              </tr>
            </thead>
            <tbody>
              {data.ballots.map((b) => (
                <tr key={b.tx + b.wallet + b.deployment + b.proposal}>
                  <td>{day.format(new Date(b.timestamp * 1000))}</td>
                  <td>
                    <a href={'https://etherscan.io/tx/' + b.tx} target="_blank" rel="noreferrer">
                      {b.title ?? 'Proposal #' + b.proposal} ↗
                    </a>
                  </td>
                  {bundle && <td>{shortAddress(b.wallet)}</td>}
                  <td>
                    {b.yesPct === 100
                      ? 'Yes'
                      : b.yesPct === 0
                        ? 'No'
                        : b.yesPct + '% yes · ' + (100 - b.yesPct) + '% no'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>
            {data.ballots === null ? 'Voting history is unavailable.' : 'No Yearn proposal votes during this recap.'}
          </p>
        )}
      </section>
    </>
  )
}
