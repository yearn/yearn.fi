import type { TRecapStory, TWrapped } from '@yearn/wrapped-contract'

export function longestHold(vaults: TWrapped['vaults']) {
  return vaults.filter((vault) => vault.isComplete).toSorted((a, b) => b.longestStreakDays - a.longestStreakDays)[0]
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

export function governanceRewardUsd(shares: number | null | undefined, price: number | null | undefined) {
  if (shares === 0) return 0
  return shares != null && price != null && price > 0 ? shares * price : null
}
