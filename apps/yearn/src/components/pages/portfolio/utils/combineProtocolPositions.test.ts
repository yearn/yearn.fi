import type { TPortfolioProtocolPosition } from '@pages/portfolio/types/position'
import { combineProtocolPositions } from '@pages/portfolio/utils/combineProtocolPositions'
import { describe, expect, it } from 'vitest'

const unit = 10n ** 18n
const stakedYfi: TPortfolioProtocolPosition = {
  id: 'governance-styfi',
  name: 'Staked YFI',
  symbol: 'stYFI',
  href: 'https://styfi.yearn.fi',
  tokenAddress: '0x42b25284e8ae427d79da78b65dffc232aaecc016',
  decimals: 18,
  activeRaw: unit,
  cooldownRaw: 0n,
  withdrawableRaw: 0n,
  walletRaw: 0n,
  valueUsd: 1_000,
  tvlUsd: 100_000,
  apy: 0.04,
  unlockTime: 100
}

describe('combineProtocolPositions', () => {
  it('adds balances and weights APY while keeping protocol TVL unchanged', () => {
    const second = { ...stakedYfi, activeRaw: 2n * unit, cooldownRaw: unit, valueUsd: 3_000, apy: 0.08 }
    const stakedYcrv = { ...stakedYfi, id: 'ycrv-boosted-staker', boostMultiplier: 2 }
    const [combined, separate] = combineProtocolPositions([stakedYfi, second, stakedYcrv])

    expect(combined).toMatchObject({
      id: 'governance-styfi',
      activeRaw: 3n * unit,
      cooldownRaw: unit,
      valueUsd: 4_000,
      tvlUsd: 100_000,
      unlockTime: undefined
    })
    expect(combined.apy).toBeCloseTo(0.07)
    expect(separate).toBe(stakedYcrv)
  })

  it('keeps unavailable valuations and APY visible as unavailable', () => {
    const second = { ...stakedYfi, valueUsd: 0, valueUsdUnavailable: true, apy: null }
    const [combined] = combineProtocolPositions([stakedYfi, second])

    expect(combined).toMatchObject({ valueUsdUnavailable: true, activeRaw: 2n * unit, apy: null })
  })
})
