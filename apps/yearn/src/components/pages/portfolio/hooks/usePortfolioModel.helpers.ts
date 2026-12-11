import {
  getVaultAddress,
  getVaultChainID,
  getVaultInfo,
  getVaultMigration,
  getVaultStaking,
  type TKongVault,
  type TKongVaultInput
} from '@pages/vaults/domain/kongVaultSelectors'
import { getCanonicalHoldingsVaultAddress } from '@pages/vaults/domain/normalizeVault'
import { isNonYearnErc4626Vault } from '@pages/vaults/domain/vaultWarnings'
import type { TYvUsdSeriesPoint } from '@pages/vaults/hooks/useYvUsdCharts'
import {
  isYvUsdAddress,
  isYvUsdVault,
  YVUSD_CHAIN_ID,
  YVUSD_LOCKED_ADDRESS,
  YVUSD_UNLOCKED_ADDRESS
} from '@pages/vaults/utils/yvUsd'
import { getVaultKey, type TVaultFlags } from '@shared/hooks/useVaultFilterUtils'
import { isZeroAddress, toAddress } from '@shared/utils'
import { calculateVaultEstimatedAPY } from '@shared/utils/vaultApy'

export function getPortfolioVaultEstimatedAPY(vault: TKongVaultInput): number | null {
  const apy = calculateVaultEstimatedAPY(vault)
  const hasHistoricalNet = 'performance' in vault && Boolean(vault.performance?.historical?.net)
  return apy === 0 && !hasHistoricalNet ? null : apy
}

export function getPortfolioApyMetrics(positions: readonly { value: number | null; apy: number | null }[]) {
  const totals = positions.reduce(
    (totals, { value, apy }) => {
      if (value === null || !Number.isFinite(value) || value <= 0) return totals

      const hasRate = apy !== null && Number.isFinite(apy)
      return {
        value: totals.value + value,
        annualReturn: totals.annualReturn + (hasRate ? value * apy : 0),
        hasRate: totals.hasRate || hasRate
      }
    },
    { value: 0, annualReturn: 0, hasRate: false }
  )

  return {
    blendedAPY: totals.hasRate ? (totals.annualReturn / totals.value) * 100 : null,
    estimatedAnnualReturn: totals.hasRate ? totals.annualReturn : null
  }
}

export function getChainAddressKey(chainID: number | undefined, address: string): string {
  return `${chainID}_${toAddress(address)}`
}

export function buildPortfolioVaultLookup(allVaults: Record<string, TKongVaultInput>): Map<string, TKongVaultInput> {
  const lookup = new Map<string, TKongVaultInput>()
  const stakingLookup = new Map<string, TKongVaultInput>()
  Object.values(allVaults).forEach((vault) => {
    const chainId = getVaultChainID(vault)
    const address = getVaultAddress(vault)
    if (chainId === YVUSD_CHAIN_ID && isYvUsdAddress(address)) return
    const base = chainId === 1 ? allVaults[getCanonicalHoldingsVaultAddress(address)] : undefined
    const canonical = base && getVaultChainID(base) === chainId ? base : vault
    const stakingAddress = getVaultStaking(vault).address

    lookup.set(getVaultKey(canonical), canonical)
    lookup.set(getChainAddressKey(chainId, address), canonical)
    if (!isZeroAddress(stakingAddress) && stakingAddress !== getVaultAddress(canonical)) {
      stakingLookup.set(getChainAddressKey(chainId, stakingAddress), canonical)
    }
  })
  stakingLookup.forEach((vault, key) => {
    lookup.set(key, vault)
  })
  return lookup
}

export function getPortfolioVaultFlags(vault: TKongVaultInput): TVaultFlags {
  return {
    hasHoldings: true,
    isMigratable: Boolean(getVaultMigration(vault)?.available),
    isRetired: Boolean(getVaultInfo(vault)?.isRetired),
    isHidden: Boolean(getVaultInfo(vault)?.isHidden),
    isNotYearn: isYvUsdVault(vault) ? false : isNonYearnErc4626Vault({ vault: vault as TKongVault })
  }
}

export function getLatestYvUsdHistoricalApyValue(
  apyData: readonly TYvUsdSeriesPoint[] | undefined,
  variant: 'locked' | 'unlocked'
): number | null {
  const value = apyData?.at(-1)?.[variant]
  return typeof value === 'number' && Number.isFinite(value) ? value / 100 : null
}

export function hasYvUsdPortfolioHoldings(holdingsKeySet: Set<string>): boolean {
  return [YVUSD_UNLOCKED_ADDRESS, YVUSD_LOCKED_ADDRESS].some((address) =>
    holdingsKeySet.has(getChainAddressKey(YVUSD_CHAIN_ID, address))
  )
}

export function resolveYvUsdFollowOnSuggestionVault({
  pinnedVault,
  candidateVault,
  unlockedVault
}: {
  pinnedVault?: TKongVaultInput | null
  candidateVault: TKongVaultInput
  unlockedVault?: TKongVaultInput | null
}): TKongVaultInput {
  const pinnedAddress = pinnedVault ? getVaultAddress(pinnedVault) : null
  const candidateAddress = getVaultAddress(candidateVault)

  if (pinnedAddress === YVUSD_LOCKED_ADDRESS && candidateAddress === YVUSD_LOCKED_ADDRESS && unlockedVault) {
    return unlockedVault
  }

  return candidateVault
}
