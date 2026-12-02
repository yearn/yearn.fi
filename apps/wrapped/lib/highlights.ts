import type { TWrapped } from '@yearn/wrapped-contract'

export function longestHold(vaults: TWrapped['vaults']): TWrapped['vaults'][number] | undefined {
  return vaults
    .filter((vault) => vault.isComplete)
    .toSorted((a, b) => b.longestStreakDays - a.longestStreakDays)
    .at(0)
}

export const dollars = (value: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)

export function earnedComparison(usd: number, days: number, voice: 'first' | 'second') {
  const first = voice === 'first'
  if (usd < 4) return 'Every dollar of yield counts.'
  if (usd < 10) {
    const coffees = Math.floor(usd / 4)
    return (
      'That’s ' +
      coffees +
      ' ' +
      (coffees === 1 ? 'coffee' : 'coffees') +
      ' ' +
      (first ? 'my vaults bought me.' : 'your vaults bought you.')
    )
  }
  if (usd <= 1000) return 'About ' + dollars(usd / days) + ' a day, earned while ' + (first ? 'I' : 'you') + ' slept.'
  return dollars(usd) + ' ' + (first ? 'I' : 'you') + ' didn’t have to work for.'
}
