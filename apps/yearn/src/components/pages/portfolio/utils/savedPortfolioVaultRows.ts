import { isPortfolioDustValueVisible } from '@pages/portfolio/hooks/portfolioVisibility'
import { getChainAddressKey } from '@pages/portfolio/hooks/usePortfolioModel.helpers'
import { type combineWalletPositions, sumKnownValues } from '@pages/portfolio/utils/savedWalletPortfolio'
import { getVaultAddress, getVaultInfo, type TKongVaultInput } from '@pages/vaults/domain/kongVaultSelectors'
import { getCanonicalHoldingsVaultAddress } from '@pages/vaults/domain/normalizeVault'
import {
  getYvUsdPositionApyBreakdown,
  isYvUsdAddress,
  type TYvUsdPositionApyBreakdown,
  type TYvUsdVariant,
  YVUSD_CHAIN_ID,
  YVUSD_LOCKED_ADDRESS,
  YVUSD_UNLOCKED_ADDRESS
} from '@pages/vaults/utils/yvUsd'
import { toAddress } from '@shared/utils'

type TIndexedVault = ReturnType<typeof combineWalletPositions>['rows'][number]
type TYvUsdApys = Record<TYvUsdVariant, number | null>

export type TSavedWalletPosition = Omit<TIndexedVault, 'shares'> & { shares?: bigint }
export type TSavedWalletVaultRow = {
  position: TSavedWalletPosition
  vault?: TKongVaultInput
  yvUsdPositionApy?: TYvUsdPositionApyBreakdown
  yvUsdHistoricalApy?: number | null
}

function combineVaultWalletValues(variants: readonly TIndexedVault[]): TIndexedVault['wallets'] {
  const valuesByWallet = new Map<string, Array<number | null>>()
  variants.forEach(({ wallets }) => {
    wallets.forEach(({ address, value }) => {
      const key = address.toLowerCase()
      const values = valuesByWallet.get(key)
      if (values) values.push(value)
      else valuesByWallet.set(key, [value])
    })
  })
  return Array.from(valuesByWallet, ([address, values]) => ({
    address,
    value: values.every((value) => value !== null) ? sumKnownValues(values) : null
  }))
}

export function getSavedPortfolioVaultRows({
  positions,
  vaultLookup,
  yvUsdVault,
  yvUsdCurrentApys,
  yvUsdHistoricalApys,
  showHiddenVaults,
  shouldHideDust
}: {
  positions: readonly TIndexedVault[]
  vaultLookup: ReadonlyMap<string, TKongVaultInput>
  yvUsdVault: TKongVaultInput
  yvUsdCurrentApys: TYvUsdApys
  yvUsdHistoricalApys: TYvUsdApys
  showHiddenVaults: boolean
  shouldHideDust: boolean
}): TSavedWalletVaultRow[] {
  const groups = new Map<string, { address: string; vault?: TKongVaultInput; variants: TIndexedVault[] }>()
  positions.forEach((position) => {
    const { chainId, vaultAddress } = position
    const isYvUsd = chainId === YVUSD_CHAIN_ID && isYvUsdAddress(vaultAddress)
    const indexedAddress = toAddress(vaultAddress)
    const canonical = chainId === 1 ? getCanonicalHoldingsVaultAddress(indexedAddress) : indexedAddress
    const vault = isYvUsd ? yvUsdVault : vaultLookup.get(getChainAddressKey(chainId, canonical))
    const address = vault ? getVaultAddress(vault) : canonical
    const key = getChainAddressKey(chainId, address)
    const group = groups.get(key)
    if (group) {
      group.variants.push(position)
      group.vault ??= vault
    } else {
      groups.set(key, { address, vault, variants: [position] })
    }
  })

  return Array.from(groups.values(), ({ address, vault, variants }): TSavedWalletVaultRow => {
    const representative = variants.find((item) => toAddress(item.vaultAddress) === address) ?? variants[0]
    const isYvUsd = representative.chainId === YVUSD_CHAIN_ID && address === YVUSD_UNLOCKED_ADDRESS
    const wallets = combineVaultWalletValues(variants)
    const hasIncompleteValue = wallets.some(({ value }) => value === null)
    const position = {
      ...representative,
      vaultAddress: address,
      shares: variants.length === 1 ? representative.shares : undefined,
      wallets,
      value: variants.length > 1 && hasIncompleteValue ? null : sumKnownValues(variants.map(({ value }) => value))
    }
    if (!isYvUsd) return { position, vault }

    const unlockedValue = variants.find((variant) => toAddress(variant.vaultAddress) === YVUSD_UNLOCKED_ADDRESS)?.value
    const lockedValue = variants.find((variant) => toAddress(variant.vaultAddress) === YVUSD_LOCKED_ADDRESS)?.value
    const blend = ({ locked: lockedApy, unlocked: unlockedApy }: TYvUsdApys) => {
      const breakdown = getYvUsdPositionApyBreakdown({ unlockedValue, lockedValue, unlockedApy, lockedApy })
      const missingApy =
        (Boolean(unlockedValue) && unlockedApy === null) || (Boolean(lockedValue) && lockedApy === null)
      return hasIncompleteValue || missingApy ? { ...breakdown, blendedApy: null, hasIncompleteValue } : breakdown
    }
    return {
      position,
      vault,
      yvUsdPositionApy: blend(yvUsdCurrentApys),
      yvUsdHistoricalApy: blend(yvUsdHistoricalApys).blendedApy
    }
  })
    .filter(({ vault, position }) => {
      if (vault && !showHiddenVaults && getVaultInfo(vault).isHidden) return false
      return position.value === null || isPortfolioDustValueVisible(position.value, shouldHideDust)
    })
    .sort((a, b) => (b.position.value ?? -1) - (a.position.value ?? -1))
}
