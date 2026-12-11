import type {
  TRecapStory,
  TSnapshotStory,
  TWrapped,
  TWrappedGovernance,
  vaultDustFilter
} from '@yearn/wrapped-contract'

export const periodDays = ({ start, end }: TWrapped['period']) =>
  Math.max(1, 1 + (Date.parse(end) - Date.parse(start)) / 86_400_000)

export function annualizeReturn(pct: number | null | undefined, days: number | null | undefined): number | undefined {
  if (pct == null || days == null || days <= 0) return undefined
  const annualized = 100 * Math.expm1((Math.log1p(pct / 100) * 365) / days)
  return Number.isFinite(annualized) ? annualized : undefined
}

export function longestHold(vaults: TWrapped['vaults']) {
  const complete = vaults.filter((vault) => vault.isComplete)
  const recapOnly = complete.some((vault) => vault.longestOverlappingStreakDays == null)
  const winner = complete
    .map((vault) => ({ vault, days: recapOnly ? vault.longestStreakDays : vault.longestOverlappingStreakDays! }))
    .toSorted((a, b) => b.days - a.days)[0]
  return winner && { ...winner, days: Math.floor(winner.days), recapOnly }
}

export function snapshotLoyalty(snapshot: TSnapshotStory | undefined, eligible: ReturnType<typeof vaultDustFilter>) {
  if (!snapshot) return
  const { longestHold: duration, comparisons } = snapshot.presentation
  const vault = snapshot.story.longestHoldVault
  if (!duration || !vault || duration.days < 30 || !eligible(vault)) return
  const rank = comparisons.loyalty
  return {
    hold: { ...vault, ...duration },
    rank:
      rank?.kind === 'rank' && rank.metric === 'longest_hold_days_lifetime' && rank.value === duration.days
        ? rank
        : undefined
  }
}

export function isDormantStory(vaults: TWrapped['vaults'], story?: TRecapStory) {
  return (
    story?.ownMoves === 0 &&
    vaults.every(
      (vault) =>
        !vault.stillHolding ||
        story.retiredVaults.some(
          ({ chainId, address }) => chainId === vault.chainId && address.toLowerCase() === vault.address.toLowerCase()
        )
    )
  )
}

export const dollars = (value: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)

export function observedGovernancePositions({ symbols, snapshots }: TWrappedGovernance) {
  return symbols
    .map((symbol, index) => ({ symbol, index }))
    .filter(({ index }) => snapshots.some(({ values }) => (values[index] ?? 0) > 0))
}

export function governancePositionCount(data: TWrappedGovernance) {
  const count = observedGovernancePositions(data).length
  // Missing observations don't establish that a wallet held zero positions.
  const complete =
    data.symbols.length > 0 &&
    data.snapshots.length > 0 &&
    data.snapshots.every(({ values }) => data.symbols.every((_, index) => values[index] != null))
  return count > 0 || complete ? count : undefined
}

export function governanceRewardUsd(shares: number | null | undefined, price: number | null | undefined) {
  if (shares === 0) return 0
  return shares != null && price != null && price > 0 ? shares * price : null
}
