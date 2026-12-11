import { hasClaimableRewardNotification } from '@pages/portfolio/claimRewards.helpers'
import { useGovernancePositions } from '@pages/portfolio/governance/useGovernancePositions'
import { normalizeSymbol } from '@pages/portfolio/hooks/getEligibleVaults'
import { filterVisiblePortfolioHoldings } from '@pages/portfolio/hooks/portfolioVisibility'
import {
  buildPortfolioVaultLookup,
  getChainAddressKey,
  hasYvUsdPortfolioHoldings,
  resolveYvUsdFollowOnSuggestionVault
} from '@pages/portfolio/hooks/usePortfolioModel.helpers'
import { useTokenSuggestions } from '@pages/portfolio/hooks/useTokenSuggestions'
import { useVaultSuggestions } from '@pages/portfolio/hooks/useVaultSuggestions'
import { useYcrvPosition } from '@pages/portfolio/ycrv/useYcrvPosition'
import { KATANA_CHAIN_ID } from '@pages/vaults/constants/addresses'
import { useAppSettings } from '@pages/vaults/contexts/useAppSettings'
import {
  getVaultChainID,
  getVaultInfo,
  getVaultMigration,
  type TKongVault,
  type TKongVaultInput
} from '@pages/vaults/domain/kongVaultSelectors'
import { useSortVaults } from '@pages/vaults/hooks/useSortVaults'
import { useYvUsdVaults } from '@pages/vaults/hooks/useYvUsdVaults'
import { usePersistedShowHiddenVaults } from '@pages/vaults/hooks/vaultsFiltersStorage'
import { deriveListKind } from '@pages/vaults/utils/vaultListFacets'
import {
  getYvUsdPositionValues,
  isYvUsdAddress,
  isYvUsdVault,
  YVUSD_LOCKED_ADDRESS,
  YVUSD_UNLOCKED_ADDRESS
} from '@pages/vaults/utils/yvUsd'
import { useWalletHoldings, useWalletStatus, useWalletTokens } from '@shared/contexts/useWallet'
import { useWeb3 } from '@shared/contexts/useWeb3'
import { useYearn } from '@shared/contexts/useYearn'
import { getVaultKey } from '@shared/hooks/useVaultFilterUtils'
import { useCallback, useMemo } from 'react'

export type TSuggestedItem =
  | {
      type: 'external'
      key: string
      vault: TKongVaultInput
      externalProtocol: string
      underlyingSymbol: string
      matchedChainID: number
    }
  | { type: 'personalized'; key: string; vault: TKongVaultInput; matchedSymbol: string; matchedChainID: number }
  | { type: 'generic'; key: string; vault: TKongVaultInput }

export type TPortfolioBlendedMetrics = {
  blendedCurrentAPY: number | null
  blendedHistoricalAPY: number | null
  estimatedAnnualReturn: number | null
}

export type TPortfolioModel = {
  hasClaimableRewards: boolean
  hasHoldings: boolean
  isActive: boolean
  isHoldingsLoading: boolean
  openLoginModal: () => void
  suggestedRows: TSuggestedItem[]
}

type TStablecoinHoldingMatch = { symbol: string; chainID: number } | null

const STABLECOIN_SUGGESTION_SYMBOLS = new Set([
  'AUSD',
  'BOLD',
  'CRVUSD',
  'DAI',
  'DOLA',
  'FRAX',
  'GHO',
  'LUSD',
  'MIM',
  'PYUSD',
  'SDAI',
  'SUSDE',
  'TUSD',
  'USDC',
  'USDD',
  'USDE',
  'USDP',
  'USDS',
  'USDT',
  'USD0'
])

function getStablecoinHoldingMatch(balances: ReturnType<typeof useWalletTokens>['balances']): TStablecoinHoldingMatch {
  return (
    Object.entries(balances ?? {})
      .flatMap(([chainIDKey, perChain]) =>
        Object.values(perChain ?? {})
          .filter((token) => {
            const symbol = normalizeSymbol(token?.symbol ?? '')
            return Boolean(token?.balance && token.balance.raw > 0n && STABLECOIN_SUGGESTION_SYMBOLS.has(symbol))
          })
          .map((token) => {
            const parsedChainID = Number(chainIDKey)
            return {
              chainID: Number.isFinite(parsedChainID) ? parsedChainID : token.chainID,
              symbol: normalizeSymbol(token.symbol),
              value: token.value
            }
          })
      )
      .sort((a, b) => b.value - a.value)[0] ?? null
  )
}

export function usePortfolioModel(): TPortfolioModel {
  const { getToken, getBalance, balances } = useWalletTokens()
  const { getVaultHoldingsUsd } = useWalletHoldings()
  const { isLoading: isWalletLoading, hasCompletedBalanceLoad } = useWalletStatus()
  const { isActive, openLoginModal, isUserConnecting, isIdentityLoading } = useWeb3()
  const { vaults, allVaults, isLoadingVaultList } = useYearn()
  const { listVault: yvUsdVault, unlockedVault: yvUsdUnlockedVault, lockedVault: yvUsdLockedVault } = useYvUsdVaults()
  const { shouldHideDust } = useAppSettings()
  const showHiddenVaults = usePersistedShowHiddenVaults()
  const governancePositions = useGovernancePositions(isActive)
  const ycrvPosition = useYcrvPosition(isActive)

  const yvUsdPosition = useMemo(
    () =>
      getYvUsdPositionValues({
        unlockedVault: yvUsdUnlockedVault,
        lockedVault: yvUsdLockedVault,
        getToken,
        getBalance
      }),
    [getBalance, getToken, yvUsdLockedVault, yvUsdUnlockedVault]
  )

  const vaultLookup = useMemo(() => buildPortfolioVaultLookup(allVaults), [allVaults])

  const holdingsVaults = useMemo(() => {
    const result: TKongVaultInput[] = []
    const seen = new Set<string>()

    Object.entries(balances || {}).forEach(([chainIDKey, perChain]) => {
      const parsedChainID = Number(chainIDKey)
      const chainID = Number.isFinite(parsedChainID) ? parsedChainID : undefined
      Object.values(perChain || {}).forEach((token) => {
        if (!token?.balance || token.balance.raw <= 0n) {
          return
        }
        if (isYvUsdAddress(token.address)) {
          return
        }
        const tokenChainID = chainID ?? token.chainID
        const tokenKey = getChainAddressKey(tokenChainID, token.address)
        const vault = vaultLookup.get(tokenKey)
        if (!vault) {
          return
        }
        const vaultKey = getVaultKey(vault)
        if (seen.has(vaultKey)) {
          return
        }
        seen.add(vaultKey)
        result.push(vault)
      })
    })

    if (yvUsdVault && yvUsdPosition.hasHoldings) {
      const yvUsdKey = getVaultKey(yvUsdVault)
      if (!seen.has(yvUsdKey)) {
        seen.add(yvUsdKey)
        result.push(yvUsdVault)
      }
    }

    return result
  }, [balances, vaultLookup, yvUsdPosition.hasHoldings, yvUsdVault])

  const getVaultValue = useCallback(
    (vault: TKongVaultInput): number =>
      isYvUsdVault(vault) ? yvUsdPosition.combinedValue : getVaultHoldingsUsd(vault),
    [getVaultHoldingsUsd, yvUsdPosition.combinedValue]
  )

  const visibleHoldingsVaults = useMemo(
    () =>
      filterVisiblePortfolioHoldings(holdingsVaults, showHiddenVaults, {
        shouldHideDust,
        getVaultValue
      }),
    [getVaultValue, holdingsVaults, shouldHideDust, showHiddenVaults]
  )

  const isSearchingBalances =
    (isActive || isUserConnecting) && (isWalletLoading || isUserConnecting || isIdentityLoading)
  const isHoldingsLoading =
    (isLoadingVaultList && isActive) ||
    isSearchingBalances ||
    !hasCompletedBalanceLoad ||
    governancePositions.isLoading ||
    ycrvPosition.isLoading

  const suggestedVaultCandidates = useMemo(
    () =>
      Object.values(vaults).filter((vault) => {
        if (getVaultChainID(vault) !== KATANA_CHAIN_ID || deriveListKind(vault) !== 'allocator') {
          return false
        }

        const isHidden = Boolean(getVaultInfo(vault)?.isHidden)
        const isRetired = Boolean(getVaultInfo(vault)?.isRetired)
        const isMigratable = Boolean(getVaultMigration(vault)?.available)
        const isHighlighted = Boolean(getVaultInfo(vault)?.isHighlighted)

        return !isHidden && !isRetired && !isMigratable && isHighlighted
      }),
    [vaults]
  )

  const sortedCandidates = useSortVaults(suggestedVaultCandidates, 'tvl', 'desc')

  const holdingsKeySet = useMemo(() => new Set(visibleHoldingsVaults.map(getVaultKey)), [visibleHoldingsVaults])

  const genericVaults = useMemo(
    () => sortedCandidates.filter((vault) => !holdingsKeySet.has(getVaultKey(vault))).slice(0, 4),
    [sortedCandidates, holdingsKeySet]
  )
  const yvUsdSuggestedVault = yvUsdLockedVault ?? allVaults[YVUSD_LOCKED_ADDRESS] ?? allVaults[YVUSD_UNLOCKED_ADDRESS]
  const stablecoinHoldingMatch = useMemo(() => getStablecoinHoldingMatch(balances), [balances])

  const tokenSuggestions = useTokenSuggestions(holdingsKeySet)
  const { suggestions: vaultSuggestions } = useVaultSuggestions(holdingsKeySet)

  const suggestedRows = useMemo((): TSuggestedItem[] => {
    const yvUsdSuggestedVaultKey = yvUsdSuggestedVault ? getVaultKey(yvUsdSuggestedVault) : null
    const hasYvUsdHoldings = hasYvUsdPortfolioHoldings(holdingsKeySet)
    const yvUsdSuggestion =
      yvUsdSuggestedVault && yvUsdSuggestedVaultKey && !hasYvUsdHoldings
        ? {
            item: stablecoinHoldingMatch
              ? {
                  type: 'personalized' as const,
                  key: `pers-${yvUsdSuggestedVaultKey}-${stablecoinHoldingMatch.symbol.toLowerCase()}`,
                  vault: yvUsdSuggestedVault,
                  matchedSymbol: stablecoinHoldingMatch.symbol,
                  matchedChainID: stablecoinHoldingMatch.chainID
                }
              : {
                  type: 'generic' as const,
                  key: `gen-${yvUsdSuggestedVaultKey}`,
                  vault: yvUsdSuggestedVault
                },
            vaultKey: yvUsdSuggestedVaultKey
          }
        : null

    const getExternalVaultSuggestion = (vault: TKongVault): TKongVaultInput => {
      return resolveYvUsdFollowOnSuggestionVault({
        pinnedVault: yvUsdSuggestedVault,
        candidateVault: vault,
        unlockedVault: yvUsdUnlockedVault
      })
    }

    const candidates: { item: TSuggestedItem; vaultKey: string }[] = [
      ...(yvUsdSuggestion ? [yvUsdSuggestion] : []),
      ...vaultSuggestions.slice(0, 2).map((ext) => {
        const vault = getExternalVaultSuggestion(ext.vault)
        return {
          item: {
            type: 'external' as const,
            key: `ext-${getVaultKey(vault)}`,
            vault,
            externalProtocol: ext.externalProtocol,
            underlyingSymbol: ext.underlyingSymbol,
            matchedChainID: ext.matchedChainID
          },
          vaultKey: getVaultKey(vault)
        }
      }),
      ...tokenSuggestions.map((ps) => ({
        item: {
          type: 'personalized' as const,
          key: `pers-${getVaultKey(ps.vault)}`,
          vault: ps.vault,
          matchedSymbol: ps.matchedSymbol,
          matchedChainID: ps.matchedChainID
        },
        vaultKey: getVaultKey(ps.vault)
      })),
      ...genericVaults.map((vault) => ({
        item: { type: 'generic' as const, key: `gen-${getVaultKey(vault)}`, vault },
        vaultKey: getVaultKey(vault)
      }))
    ]

    const seen = new Set<string>()
    return candidates
      .filter(({ vaultKey }) => {
        if (seen.has(vaultKey)) return false
        seen.add(vaultKey)
        return true
      })
      .slice(0, 4)
      .map(({ item }) => item)
  }, [
    vaultSuggestions,
    tokenSuggestions,
    genericVaults,
    yvUsdSuggestedVault,
    yvUsdUnlockedVault,
    holdingsKeySet,
    stablecoinHoldingMatch
  ])

  return {
    hasClaimableRewards: hasClaimableRewardNotification(
      (governancePositions.governanceReward?.usdValue ?? 0) + (ycrvPosition.reward?.usdValue ?? 0)
    ),
    hasHoldings:
      visibleHoldingsVaults.length > 0 || governancePositions.positions.length > 0 || Boolean(ycrvPosition.position),
    isActive,
    isHoldingsLoading,
    openLoginModal,
    suggestedRows
  }
}
