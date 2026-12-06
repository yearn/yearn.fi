'use client'

import { ChartLegend } from '@wrapped/components/ChartLegend'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import { formatNumber } from '@wrapped/lib/experiments'
import { dollars, longestHold } from '@wrapped/lib/highlights'
import { monthName } from '@wrapped/lib/monthlyActivity'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import type { TVaultIdentity, TWrapped, TWrappedHighlights } from '@yearn/wrapped-contract'
import { CONTRIBUTION_COLORS } from '@yearn/wrapped-contract/growth-contributions'
import { useId, useState } from 'react'

const snapshotDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })
const compactDollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2
})

function ChainBalances({ data, year }: { data?: TWrappedHighlights; year: number }) {
  const detailId = useId()
  const [selected, setSelected] = useState<string | null>(null)
  const snapshots = data?.chainBalances ?? []
  const snapshot = snapshots.find(({ date }) => date === selected) ?? snapshots.at(-1)
  const chains =
    data?.depositChains.map(({ id, name }, index) => {
      const balance = snapshot?.values.find(({ chainId }) => chainId === id)
      return {
        id,
        name,
        color: CONTRIBUTION_COLORS[index % CONTRIBUTION_COLORS.length],
        usd: balance?.usd ?? null,
        partial: balance?.coverage === 'partial'
      }
    }) ?? []
  const knownChains = chains.flatMap(({ usd, ...chain }) => (usd === null ? [] : [{ ...chain, usd }]))
  const total = knownChains.length > 0 ? knownChains.reduce((sum, { usd }) => sum + usd, 0) : null
  const partial = total !== null && (knownChains.length < chains.length || knownChains.some((chain) => chain.partial))
  const segments = total
    ? knownChains.reduce(
        ({ offset, stops }, { color, usd }) => {
          const next = offset + (usd / total) * 100
          return { offset: next, stops: [...stops, `${color} ${offset}% ${next}%`] }
        },
        { offset: 0, stops: [] as string[] }
      ).stops
    : []
  return (
    <section className="highlight-card highlight-chains">
      <h2>Your chains</h2>
      {chains.length === 0 ? (
        <p>{data ? 'No vault deposits this year.' : 'Chain balances are unavailable.'}</p>
      ) : (
        <div className="highlight-chain-body">
          <div className="highlight-ring">
            <div
              className="highlight-donut"
              style={{ background: segments.length ? `conic-gradient(${segments.join(', ')})` : undefined }}
            >
              <div id={detailId} className="highlight-donut-center">
                {snapshot && <time dateTime={snapshot.date}>{snapshotDate.format(new Date(snapshot.date))}</time>}
                <strong title={total === null ? undefined : dollars(total)}>
                  {total === null ? 'Unavailable' : total >= 1000 ? compactDollars.format(total) : dollars(total)}
                </strong>
                {partial && <small className="highlight-balance-status">Partial</small>}
              </div>
            </div>
            {Array.from({ length: 12 }, (_, index) => {
              const month = `${year}-${String(index + 1).padStart(2, '0')}`
              const date = snapshots.find((entry) => entry.date.startsWith(month))?.date
              const selectMonth = date ? () => setSelected(date) : undefined
              const angle = (index * Math.PI) / 6
              return (
                <button
                  key={month}
                  type="button"
                  className="highlight-month"
                  style={{ left: `${50 + 42 * Math.sin(angle)}%`, top: `${50 - 42 * Math.cos(angle)}%` }}
                  disabled={!date}
                  aria-label={
                    date
                      ? `Vault balances on ${fullDate.format(new Date(date))}`
                      : `${monthName(month, 'long')} balances unavailable`
                  }
                  aria-pressed={date ? snapshot?.date === date : undefined}
                  aria-controls={date ? detailId : undefined}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch') selectMonth?.()
                  }}
                  onFocus={selectMonth}
                  onClick={selectMonth}
                >
                  {monthName(month, 'short')}
                </button>
              )
            })}
          </div>
          <div className="highlight-chain-legend">
            <ChartLegend
              items={chains}
              heading={<p>USD balances on deposit chains</p>}
              renderItems={(entries) => (
                <dl className="chart-legend-items">
                  {entries.map(({ id, name, color, usd, partial }) => (
                    <div key={id}>
                      <dt>
                        <span aria-hidden="true" style={{ backgroundColor: color }} />
                        <span>{name}</span>
                      </dt>
                      <dd>
                        {usd === null ? 'Unavailable' : dollars(usd)}
                        {usd !== null && partial && <small className="highlight-balance-status"> · Partial</small>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            />
          </div>
        </div>
      )}
    </section>
  )
}

function HighlightVault({
  vault,
  images,
  showSymbol = false
}: {
  vault: TVaultIdentity
  images?: TStoryVaultData['images']
  showSymbol?: boolean
}) {
  return (
    <div className="highlight-vault">
      <VaultAssetLogo vault={vault} images={images} showChain={false} />
      <div>
        <p className="highlight-vault-name" title={vault.name}>
          {vault.name}
        </p>
        {showSymbol && vault.assetSymbol !== vault.name && (
          <p className="highlight-vault-symbol">{vault.assetSymbol}</p>
        )}
      </div>
    </div>
  )
}

export function VaultHighlights({ payload, vaultData }: { payload: TWrapped; vaultData?: TStoryVaultData }) {
  const hold = longestHold(payload.vaults)
  const goTo = payload.highlights?.goTo
  const holdLabel = payload.vaults.some((vault) => !vault.isComplete) ? 'longest verified hold' : 'longest hold'
  const identity = (vault: { chainId: number; address: string; label: string }) =>
    vaultData?.identities.find(
      ({ chainId, address }) => chainId === vault.chainId && address.toLowerCase() === vault.address.toLowerCase()
    ) ?? vaultIdentity(vault, null)
  return (
    <div className="vault-highlights">
      <ChainBalances data={payload.highlights} year={payload.period.year} />
      <section className="highlight-card highlight-stat">
        <h2>
          Your {holdLabel}
          {hold && `, at ${formatNumber(hold.longestStreakDays)} ${hold.longestStreakDays === 1 ? 'day' : 'days'} is:`}
        </h2>
        {hold ? (
          <HighlightVault vault={identity(hold)} images={vaultData?.images} showSymbol />
        ) : (
          <p>Hold history is unavailable.</p>
        )}
      </section>
      <section className="highlight-card highlight-stat">
        <h2>
          Your go-to{goTo && ` with ${formatNumber(goTo.deposits)} ${goTo.deposits === 1 ? 'deposit' : 'deposits'} is:`}
        </h2>
        {goTo ? (
          <HighlightVault vault={identity(goTo)} images={vaultData?.images} />
        ) : (
          <p>{payload.highlights ? 'No vault deposits this year.' : 'Deposit ranking is unavailable.'}</p>
        )}
      </section>
    </div>
  )
}
