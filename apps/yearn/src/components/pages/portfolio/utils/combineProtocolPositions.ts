import type { TPortfolioProtocolPosition } from '@pages/portfolio/types/position'
import { toNormalizedValue } from '@shared/utils'

export function combineProtocolPositions(
  positions: readonly TPortfolioProtocolPosition[]
): TPortfolioProtocolPosition[] {
  const groups = new Map<string, TPortfolioProtocolPosition[]>()
  positions.forEach((position) => {
    const group = groups.get(position.id)
    if (group) group.push(position)
    else groups.set(position.id, [position])
  })
  return Array.from(groups.values(), (group) => {
    const first = group[0]
    if (group.length === 1) return first

    const totals = group.reduce(
      (sum, position) => {
        const { activeRaw, cooldownRaw, withdrawableRaw, walletRaw, apy, decimals } = position
        const weight = toNormalizedValue(activeRaw + cooldownRaw + withdrawableRaw + walletRaw, decimals)
        return {
          activeRaw: sum.activeRaw + activeRaw,
          cooldownRaw: sum.cooldownRaw + cooldownRaw,
          withdrawableRaw: sum.withdrawableRaw + withdrawableRaw,
          walletRaw: sum.walletRaw + walletRaw,
          valueUsd: sum.valueUsd + position.valueUsd,
          valueUsdUnavailable: sum.valueUsdUnavailable || Boolean(position.valueUsdUnavailable),
          weightedApy: sum.weightedApy !== null && apy !== null ? sum.weightedApy + apy * weight : null,
          weight: sum.weight + weight
        }
      },
      {
        activeRaw: 0n,
        cooldownRaw: 0n,
        withdrawableRaw: 0n,
        walletRaw: 0n,
        valueUsd: 0,
        valueUsdUnavailable: false,
        weightedApy: 0 as number | null,
        weight: 0
      }
    )
    const { weightedApy, weight, ...holdings } = totals
    return {
      ...first,
      ...holdings,
      apy: weightedApy !== null && weight > 0 ? weightedApy / weight : null,
      // Each wallet may have a different unlock date or boost.
      unlockTime: undefined,
      boostMultiplier: undefined,
      cooldown: undefined
    }
  })
}
