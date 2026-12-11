import { PortfolioWalletLabel } from '@pages/portfolio/components/PortfolioWalletLabel'
import { ProtocolPositionRow } from '@pages/portfolio/components/ProtocolPositionRow'
import { useSavedGovernancePositions } from '@pages/portfolio/governance/useGovernancePositions'
import type { TPortfolioProtocolPosition } from '@pages/portfolio/types/position'
import { combineProtocolPositions } from '@pages/portfolio/utils/combineProtocolPositions'
import { useSavedYcrvPositions } from '@pages/portfolio/ycrv/useYcrvPosition'
import { VaultsListHead } from '@pages/vaults/components/list/VaultsListHead'
import type { TSortDirection } from '@shared/types'
import { numberSort } from '@shared/utils/helpers'
import type { Address } from 'viem'

export function SavedWalletOtherPositions({
  wallets,
  groupByWallet,
  isConnectedView,
  sortBy,
  sortDirection,
  onSort
}: {
  wallets: readonly Address[]
  groupByWallet: boolean
  isConnectedView: boolean
  sortBy: string
  sortDirection: TSortDirection
  onSort: (field: string, direction: TSortDirection) => void
}) {
  const governance = useSavedGovernancePositions(wallets)
  const ycrv = useSavedYcrvPositions(wallets)
  const sources = [...governance, ...ycrv]
  const isLoading = sources.some((source) => source.isLoading)
  const incomplete = sources.filter((source) => source.isIncomplete)
  const groups = wallets.map((wallet, index) => {
    const stakedYcrv = ycrv[index]?.position
    const positions = [...(governance[index]?.positions ?? []), ...(stakedYcrv ? [stakedYcrv] : [])]
    return { wallet, positions }
  })
  const positions = groups.flatMap((group) => group.positions)
  if (!positions.length && !isLoading && !incomplete.length) return null

  function renderRows(rows: TPortfolioProtocolPosition[]) {
    const sorted = sortDirection
      ? rows.toSorted((a, b) => {
          if (sortBy === 'apy') return numberSort({ a: a.apy ?? 0, b: b.apy ?? 0, sortDirection })
          if (sortBy === 'tvl') return numberSort({ a: a.tvlUsd, b: b.tvlUsd, sortDirection })
          if (sortBy !== 'holdings') return 0
          const unavailableOrder = Number(Boolean(a.valueUsdUnavailable)) - Number(Boolean(b.valueUsdUnavailable))
          return unavailableOrder || (sortDirection === 'asc' ? a.valueUsd - b.valueUsd : b.valueUsd - a.valueUsd)
        })
      : rows
    return sorted.map((position) => <ProtocolPositionRow key={position.id} position={position} />)
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Other Positions">
      <div>
        <h2 className="font-semibold text-lg text-text-primary">Other Positions</h2>
        <p className="text-sm text-text-secondary">Balances not included in charts and totals above</p>
      </div>
      {isLoading || incomplete.length ? (
        <div role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-text-secondary">
          {isLoading ? 'Loading other positions…' : 'Some other positions are unavailable.'}
          {!isLoading && incomplete.length ? (
            <button
              type="button"
              className="underline"
              onClick={() => incomplete.forEach(({ refetch }) => void refetch())}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      {positions.length ? (
        <div className="rounded-lg">
          <VaultsListHead
            sortBy={sortBy}
            sortDirection={sortDirection}
            onSort={onSort}
            wrapperClassName="rounded-t-lg border border-border bg-surface-secondary"
            containerClassName="rounded-t-lg bg-surface-secondary"
            items={[
              { label: 'Position', value: 'vault', sortable: false, className: 'col-span-12' },
              { label: 'Est. APY', value: 'apy', sortable: isConnectedView, className: 'col-span-4' },
              { label: 'TVL', value: 'tvl', sortable: isConnectedView, className: 'col-span-4' },
              { label: 'Your Holdings', value: 'holdings', className: 'col-span-4 justify-end' }
            ]}
          />
          <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-border md:rounded-t-none md:border-t-0">
            {groupByWallet
              ? groups
                  .filter((group) => group.positions.length)
                  .map(({ wallet, positions: walletPositions }) => (
                    <div key={wallet} className="flex flex-col gap-px">
                      <h3 className="bg-surface-secondary px-4 py-2.5 font-semibold text-sm md:px-6">
                        <PortfolioWalletLabel wallet={wallet} className="wrap-anywhere" />
                      </h3>
                      {renderRows(walletPositions)}
                    </div>
                  ))
              : renderRows(combineProtocolPositions(positions))}
          </div>
        </div>
      ) : null}
    </section>
  )
}
