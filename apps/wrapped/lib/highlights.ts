import type { TWrapped } from '@yearn/wrapped-contract'

export function longestHold(vaults: TWrapped['vaults']): TWrapped['vaults'][number] | undefined {
  return vaults
    .filter((vault) => vault.isComplete)
    .toSorted((a, b) => b.longestStreakDays - a.longestStreakDays)
    .at(0)
}

export const dollars = (value: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)
