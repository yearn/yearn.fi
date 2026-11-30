import type { VaultWidgetTransactionPlan } from '@yearn/vault-widget/headless'
import { Button } from '@yearn/vault-widget/internal/components/shared/Button'
import { buildDepositBatch } from '@yearn/vault-widget/internal/components/widget/deposit/depositBatch'
import { InputTokenAmount } from '@yearn/vault-widget/internal/components/widget/InputTokenAmount'
import {
  buildDirectApprovalPlan,
  buildEligibleStyledWidgetPlan
} from '@yearn/vault-widget/internal/components/widget/shared/plannedTransaction'
import { useReadContract } from '@yearn/vault-widget/internal/hooks/useAppWagmi'
import { useAtomicBatchCapability } from '@yearn/vault-widget/internal/hooks/useAtomicBatchCapability'
import { useDebouncedInput } from '@yearn/vault-widget/internal/hooks/useDebouncedInput'
import type { VaultUserData } from '@yearn/vault-widget/internal/hooks/useVaultUserData'
import { useVaultWidgetSpotPrices } from '@yearn/vault-widget/internal/hooks/useVaultWidgetSpotPrices'
import { useVerifiedStakingAddress } from '@yearn/vault-widget/internal/hooks/useVerifiedStakingAddress'
import { useVerifiedTokenDecimals } from '@yearn/vault-widget/internal/hooks/useVerifiedTokenDecimals'
import { IconChevron } from '@yearn/vault-widget/internal/icons/IconChevron'
import { IconCross } from '@yearn/vault-widget/internal/icons/IconCross'
import { IconSettings } from '@yearn/vault-widget/internal/icons/IconSettings'
import { cl, formatTAmount, toAddress } from '@yearn/vault-widget/internal/utils'
import { getBatchReason, type TWidgetAnalyticsContext } from '@yearn/vault-widget/internal/utils/analytics'
import { requiresAllowanceResetBeforeApproval } from '@yearn/vault-widget/internal/utils/approve'
import { ETH_TOKEN_ADDRESS } from '@yearn/vault-widget/internal/utils/constants'
import { YVUSD_LOCKED_ZAP_ADDRESS } from '@yearn/vault-widget/internal/utils/yvUsd'
import type { VaultWidgetAnalyticsProperties } from '@yearn/vault-widget/runtime'
import { isVaultWidgetExecutionConfigured, useVaultWidgetRuntime } from '@yearn/vault-widget/runtime'
import type { TToken } from '@yearn/vault-widget/types'
import { YBOLD_STAKING_ADDRESS, YBOLD_VAULT_ADDRESS } from '@yearn/vault-widget/ybold'
import type { ReactElement, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { erc4626Abi, formatUnits, isAddressEqual } from 'viem'
import { SettingsPanel } from '../SettingsPanel'
import { PriceImpactWarning } from '../shared/PriceImpactWarning'
import { getProtectedEnsoQuoteError } from '../shared/protectedEnsoQuoteError'
import { isProtectedEnsoTransactionStepEnabled } from '../shared/protectedEnsoTransaction'
import { TokenSelectorOverlay } from '../shared/TokenSelectorOverlay'
import { TransactionOverlay, type TransactionStep } from '../shared/TransactionOverlay'
import {
  getProtectedEnsoQuoteCandidate,
  type ProtectedEnsoQuoteRequest,
  useProtectedEnsoQuoteState
} from '../shared/useProtectedEnsoQuoteState'
import { useResetEnsoSelection } from '../shared/useResetEnsoSelection'
import { useWidgetContext } from '../shared/useWidgetContext'
import { formatWidgetAllowance, formatWidgetValue } from '../shared/valueDisplay'
import { WidgetHeader } from '../shared/WidgetHeader'
import { WidgetLoadingSkeleton } from '../shared/WidgetLoadingSkeleton'
import { getKnownVaultTokenLogoMetaByAddress } from '../tokenLogo.utils'
import { DEPOSIT_COMMON_TOKENS_BY_CHAIN } from '../withdraw/constants'
import { AnnualReturnOverlay } from './AnnualReturnOverlay'
import { ApprovalOverlay } from './ApprovalOverlay'
import { ApprovalResetWarning } from './ApprovalResetWarning'
import { shouldBlockDepositApprovalForAllowanceReset } from './approvalReset'
import { getDepositApprovalSpender } from './approvalSpender'
import { DepositDetails } from './DepositDetails'
import { handleDepositStepSuccess } from './depositStepSuccess'
import { getStructurallyExcludedDepositTokenAddresses } from './tokenSelectorFiltering'
import type { DepositRouteType } from './types'
import { useDepositError } from './useDepositError'
import { useDepositFlow } from './useDepositFlow'
import { useDepositNotifications } from './useDepositNotifications'
import { useFetchMaxQuote } from './useFetchMaxQuote'
import { VaultSharesOverlay } from './VaultSharesOverlay'
import { VaultShareValueOverlay } from './VaultShareValueOverlay'
import { calculateDepositValueInfo } from './valuation'

interface Props {
  vaultAddress: `0x${string}`
  assetAddress: `0x${string}`
  directDepositTokenAddress?: `0x${string}`
  stakingAddress?: `0x${string}`
  disableDepositStaking?: boolean
  chainId: number
  vaultAPR?: number
  vaultSymbol: string
  stakingSource?: string
  vaultUserData: VaultUserData
  handleDepositSuccess?: () => void
  onOpenSettings?: () => void
  isSettingsOpen?: boolean
  onAmountChange?: (value: string) => void
  onTokenSelectionChange?: (address: `0x${string}`, chainId: number) => void
  prefill?: {
    address: `0x${string}`
    chainId: number
    amount?: string
    requestKey?: number | string
  }
  onPrefillApplied?: () => void
  onUserTokenSelectionChange?: (address: `0x${string}`, chainId: number) => void
  forceStake?: boolean
  hideSettings?: boolean
  disableBorderRadius?: boolean
  collapseDetails?: boolean
  detailsContent?: ReactNode
  contentBelowInput?: ReactNode
  contentAboveButton?: ReactNode
  actionLabelOverride?: string
  titleOverride?: string
  vaultSharesLabel?: string
  hideDetails?: boolean
  hideActionButton?: boolean
  hideContainerBorder?: boolean
  headerActions?: ReactNode
  tokenSelectorExtraTokens?: TToken[]
  inputTokenLogoURIOverride?: string
  deferSuccessEffectsUntilClose?: boolean
  deferSuccessEffectsUntilConfettiEnd?: boolean
  disableTokenSelector?: boolean
}

type DepositActionCopy = {
  actionLabel: string
  progressLabel: string
  pastTenseLabel: string
}

function getDepositActionCopy(routeType: DepositRouteType): DepositActionCopy {
  if (routeType === 'DIRECT_STAKE') {
    return {
      actionLabel: 'Stake',
      progressLabel: 'Staking',
      pastTenseLabel: 'staked'
    }
  }

  return {
    actionLabel: 'Deposit',
    progressLabel: 'Depositing',
    pastTenseLabel: 'deposited'
  }
}

function getDepositButtonLabel(
  isLoadingRoute: boolean,
  needsApproval: boolean,
  routeType: DepositRouteType,
  actionLabelOverride?: string
): string {
  if (isLoadingRoute) {
    return 'Fetching quote'
  }

  const { actionLabel } = getDepositActionCopy(routeType)
  const resolvedActionLabel = actionLabelOverride ?? actionLabel
  if (needsApproval) {
    return `Approve & ${resolvedActionLabel}`
  }

  return resolvedActionLabel
}

function getTokenLogoURI(token: unknown): string | undefined {
  if (!token || typeof token !== 'object' || !('logoURI' in token)) {
    return undefined
  }

  return typeof token.logoURI === 'string' ? token.logoURI : undefined
}

export function WidgetDeposit({
  vaultAddress,
  assetAddress,
  directDepositTokenAddress,
  stakingAddress,
  disableDepositStaking,
  chainId,
  vaultAPR,
  vaultSymbol,
  stakingSource,
  vaultUserData,
  handleDepositSuccess: onDepositSuccess,
  onOpenSettings,
  isSettingsOpen,
  onAmountChange,
  onTokenSelectionChange,
  prefill,
  onPrefillApplied,
  onUserTokenSelectionChange,
  forceStake = false,
  hideSettings: _hideSettings,
  disableBorderRadius,
  collapseDetails,
  detailsContent,
  contentBelowInput,
  contentAboveButton,
  actionLabelOverride,
  titleOverride,
  vaultSharesLabel,
  hideDetails = false,
  hideActionButton = false,
  hideContainerBorder = false,
  headerActions,
  tokenSelectorExtraTokens,
  inputTokenLogoURIOverride,
  deferSuccessEffectsUntilClose = false,
  deferSuccessEffectsUntilConfettiEnd = true,
  disableTokenSelector = false
}: Props): ReactElement {
  const bootstrapEnsoQuoteDebugRef = useRef<Record<string, unknown> | null>(null)
  const lastBootstrapEnsoQuoteDebugKeyRef = useRef<string | null>(null)
  const lastProtectedEnsoQuoteDebugKeyRef = useRef<string | null>(null)
  const {
    account,
    openLoginModal,
    refreshWalletBalances,
    getToken,
    zapSlippage,
    isAutoStakingEnabled,
    trackEvent,
    ensoEnabled,
    isWalletSafe
  } = useWidgetContext({ chainId, vaultAddress })
  const runtime = useVaultWidgetRuntime()
  const allVaults = runtime.catalog.knownVaults
  const setIsAutoStakingEnabled = runtime.settings.setAutoStake
  const enableTokenListFetch = runtime.catalog.enableTokenList

  const [showVaultSharesModal, setShowVaultSharesModal] = useState(false)
  const [showVaultShareValueModal, setShowVaultShareValueModal] = useState(false)
  const [showAnnualReturnModal, setShowAnnualReturnModal] = useState(false)
  const [showApprovalOverlay, setShowApprovalOverlay] = useState(false)
  const [disableApprovalOverlaySetUnlimited, setDisableApprovalOverlaySetUnlimited] = useState(false)
  const [showTransactionOverlay, setShowTransactionOverlay] = useState(false)
  const [batchFallbackKey, setBatchFallbackKey] = useState<string>()
  const [activeTransactionPlan, setActiveTransactionPlan] = useState<VaultWidgetTransactionPlan | undefined>()
  const [isDetailsPanelOpen, setIsDetailsPanelOpen] = useState(false)
  const [isYBoldAutoStakeWarningDismissing, setIsYBoldAutoStakeWarningDismissing] = useState(false)
  const [isYBoldAutoStakeWarningExiting, setIsYBoldAutoStakeWarningExiting] = useState(false)
  const [approvalRouteRefreshKey, setApprovalRouteRefreshKey] = useState(0)
  const yBoldAutoStakeWarningTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const yBoldAutoStakeWarningExitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const {
    assetToken,
    vaultToken: vault,
    stakingToken,
    pricePerShare,
    isLoading: isLoadingVaultData,
    refetch: refetchVaultUserData
  } = vaultUserData

  // ============================================================================
  // Token Selection & Input
  // ============================================================================
  const [selectedToken, setSelectedToken] = useState<`0x${string}` | undefined>(prefill?.address ?? assetAddress)
  const [selectedChainId, setSelectedChainId] = useState<number | undefined>(prefill?.chainId)
  const [showTokenSelector, setShowTokenSelector] = useState(false)
  const appliedPrefillRef = useRef<string | null>(null)

  // Derived token values
  const depositToken = selectedToken || assetAddress
  const sourceChainId = selectedChainId || chainId
  const isCrossChain = sourceChainId !== chainId
  const {
    supported: supportsAtomicBatch,
    status: batchCapability,
    capabilityKey,
    disableBatch
  } = useAtomicBatchCapability({
    account,
    chainId: sourceChainId,
    enabled: !isWalletSafe && !isCrossChain
  })
  const isNativeToken = toAddress(depositToken) === toAddress(ETH_TOKEN_ADDRESS)
  const selectedExtraToken = useMemo(
    () =>
      tokenSelectorExtraTokens?.find(
        (token) => token.chainId === sourceChainId && toAddress(token.address) === toAddress(depositToken)
      ),
    [tokenSelectorExtraTokens, sourceChainId, depositToken]
  )
  const tokenSelectorExcludedTokens = useMemo(() => {
    const excluded = new Set<string>([toAddress(vaultAddress).toLowerCase()])

    if (stakingAddress) {
      excluded.add(toAddress(stakingAddress).toLowerCase())
    }

    getStructurallyExcludedDepositTokenAddresses({
      allVaults,
      destinationVaultAddress: vaultAddress
    }).forEach((address) => {
      excluded.add(toAddress(address).toLowerCase())
    })

    return [...excluded].map((address) => toAddress(address))
  }, [allVaults, stakingAddress, vaultAddress])
  const tokenSelectorTopTokens = useMemo(() => {
    const topTokens: Record<number, `0x${string}`[]> = { ...DEPOSIT_COMMON_TOKENS_BY_CHAIN }
    const orderedAddresses = [assetAddress, ...(topTokens[chainId] || [])]
    topTokens[chainId] = [...new Set(orderedAddresses.map((address) => toAddress(address) as `0x${string}`))]
    return topTokens
  }, [assetAddress, chainId])

  const inputToken = useMemo(() => {
    if (sourceChainId === chainId && depositToken === assetAddress) {
      return assetToken
    }
    if (selectedExtraToken) {
      return selectedExtraToken
    }
    return getToken({ address: depositToken, chainId: sourceChainId })
  }, [getToken, depositToken, sourceChainId, chainId, assetAddress, assetToken, selectedExtraToken])
  const { getUsdPrice } = useVaultWidgetSpotPrices([inputToken, assetToken])
  const knownVaultTokenLogoMetaByAddress = useMemo(
    () => getKnownVaultTokenLogoMetaByAddress({ allVaults, chainId: sourceChainId }),
    [allVaults, sourceChainId]
  )
  const knownInputTokenLogoToken = inputToken?.address
    ? knownVaultTokenLogoMetaByAddress[toAddress(inputToken.address).toLowerCase()]?.logoToken
    : undefined
  const inputTokenLogoURI =
    inputTokenLogoURIOverride ??
    selectedExtraToken?.logoURI ??
    (knownInputTokenLogoToken ? knownInputTokenLogoToken.logoURI : getTokenLogoURI(inputToken))
  const inputTokenLogoAddress = knownInputTokenLogoToken?.address ?? inputToken?.address
  const inputTokenLogoChainID = knownInputTokenLogoToken?.chainId ?? inputToken?.chainId

  const openTokenSelector = (): void => {
    enableTokenListFetch()
    setShowTokenSelector(true)
  }
  const canOpenTokenSelector = ensoEnabled && !disableTokenSelector

  const shouldStakeDeposit = forceStake || isAutoStakingEnabled
  const { verifiedStakingAddress: stakingDepositAddress, isVerifyingStaking } = useVerifiedStakingAddress({
    stakingAddress: disableDepositStaking ? undefined : stakingAddress,
    vaultAddress,
    chainId
  })

  const destinationToken = useMemo(() => {
    if (shouldStakeDeposit && stakingDepositAddress) return stakingDepositAddress
    return vaultAddress
  }, [shouldStakeDeposit, stakingDepositAddress, vaultAddress])

  const depositInput = useDebouncedInput(inputToken?.decimals ?? 18)
  const [depositAmount, , setDepositInput] = depositInput
  // Transactions only see an amount once the input token's decimals are confirmed on-chain.
  const verifiedInputDecimals = useVerifiedTokenDecimals({ token: inputToken, chainId: sourceChainId })
  const inputDecimals = verifiedInputDecimals.decimals
  const hasVerifiedInputDecimals = inputDecimals !== undefined
  const shouldCollapseDetails = Boolean(collapseDetails && !hideDetails && !hideActionButton)
  const [ensoQuoteRequest, setEnsoQuoteRequest] = useState<ProtectedEnsoQuoteRequest>({
    purpose: 'calibration',
    slippagePercentage: 0
  })
  const ensoQuoteSlippage = ensoQuoteRequest.slippagePercentage
  const requestExecutionQuote = useCallback((slippagePercentage: number) => {
    setEnsoQuoteRequest({ purpose: 'execution', slippagePercentage })
  }, [])

  useEffect(() => {
    onAmountChange?.(depositAmount.formValue)
  }, [depositAmount.formValue, onAmountChange])

  useEffect(() => {
    onTokenSelectionChange?.(depositToken, sourceChainId)
  }, [depositToken, onTokenSelectionChange, sourceChainId])

  useEffect(() => {
    if (!prefill) return
    const key = `${prefill.requestKey ?? ''}-${prefill.address}-${prefill.chainId}-${prefill.amount}`
    if (appliedPrefillRef.current === key) return
    appliedPrefillRef.current = key

    const canApplyDirectStakeToken =
      forceStake && toAddress(prefill.address) === toAddress(vaultAddress) && prefill.chainId === chainId
    const canApplyPrefilledToken =
      ensoEnabled ||
      canApplyDirectStakeToken ||
      (toAddress(prefill.address) === toAddress(assetAddress) && prefill.chainId === chainId)

    setSelectedToken(canApplyPrefilledToken ? prefill.address : assetAddress)
    setSelectedChainId(canApplyPrefilledToken ? prefill.chainId : undefined)
    if (prefill.amount !== undefined) {
      setDepositInput(prefill.amount)
    }
    onPrefillApplied?.()
  }, [prefill, ensoEnabled, assetAddress, chainId, forceStake, vaultAddress, setDepositInput, onPrefillApplied])

  useResetEnsoSelection({
    ensoEnabled,
    selectedToken,
    selectedChainId,
    assetAddress,
    allowedTokenAddress: forceStake ? vaultAddress : undefined,
    chainId,
    showTokenSelector,
    setSelectedToken,
    setSelectedChainId,
    setShowTokenSelector
  })

  // Render-time state adjustment: close panel when collapse is disabled
  if (!shouldCollapseDetails && isDetailsPanelOpen) {
    setIsDetailsPanelOpen(false)
  }

  const availableDeposit = vaultUserData.erc4626 ? vaultUserData.availableToDeposit : inputToken?.balance.raw
  const { routeType, activeFlow } = useDepositFlow({
    directDepositLimit: vaultUserData.erc4626?.maxDeposit,
    directDepositDisabled: !!vaultUserData.error || (!!vaultUserData.erc4626 && depositAmount.isDebouncing),
    depositToken,
    assetAddress,
    directDepositTokenAddress,
    destinationToken,
    vaultAddress,
    stakingAddress: stakingDepositAddress,
    amount: hasVerifiedInputDecimals ? depositAmount.debouncedBn : 0n,
    currentAmount: hasVerifiedInputDecimals ? depositAmount.bn : 0n,
    account,
    chainId,
    sourceChainId,
    destinationChainId: vault?.chainId,
    inputDecimals: inputDecimals ?? 0,
    vaultDecimals: vault?.decimals ?? 18,
    slippage: ensoQuoteSlippage,
    ensoQuotePurpose: ensoQuoteRequest.purpose,
    ensoEnabled,
    routeRefreshKey: approvalRouteRefreshKey,
    stakingSource
  })

  const isEnsoRoute = routeType === 'ENSO'
  const ensoRouteHasSwap = isEnsoRoute && Boolean(activeFlow.periphery.routeHasSwap)
  const { approveNotificationParams, depositNotificationParams } = useDepositNotifications({
    inputToken,
    vault,
    stakingToken,
    depositToken,
    assetAddress,
    destinationToken,
    stakingAddress: stakingDepositAddress,
    account,
    sourceChainId,
    chainId,
    depositAmount: depositAmount.debouncedBn,
    expectedShareAmount: isEnsoRoute ? activeFlow.periphery.minExpectedOut : activeFlow.periphery.expectedOut,
    routeType,
    routerAddress: activeFlow.periphery.routerAddress,
    isCrossChain,
    bridgeProtocol: activeFlow.periphery.bridgeProtocol
  })

  const depositError = useDepositError({
    amount: depositAmount.bn,
    debouncedAmount: depositAmount.debouncedBn,
    isDebouncing: depositAmount.isDebouncing,
    balance: availableDeposit ?? 0n,
    account,
    isLoadingRoute: activeFlow.periphery.isLoadingRoute,
    flowError: activeFlow.periphery.error,
    routeType,
    selectedToken,
    vaultAddress,
    isAutoStakingEnabled: shouldStakeDeposit
  })

  const willReceiveStakedShares = routeType === 'DIRECT_STAKE' || (shouldStakeDeposit && !!stakingDepositAddress)
  const receivedSharesLabel = willReceiveStakedShares ? 'Staked shares' : (vaultSharesLabel ?? 'Vault shares')
  const sharesDecimals = willReceiveStakedShares
    ? (stakingToken?.decimals ?? vault?.decimals ?? 18)
    : (vault?.decimals ?? 18)
  const vaultDecimals = vault?.decimals ?? 18
  const normalizedExpectedOut = activeFlow.periphery.normalizedExpectedOut
  const normalizedMinExpectedOut = activeFlow.periphery.normalizedMinExpectedOut
  const isLoadingQuote = activeFlow.periphery.isLoadingRoute || activeFlow.periphery.isLoadingExpectedOutNormalization

  const estimatedAnnualReturn = useMemo(() => {
    if (depositAmount.debouncedBn === 0n || !vaultAPR) return 0
    return Number(formatUnits(depositAmount.debouncedBn, inputToken?.decimals ?? 18)) * vaultAPR
  }, [depositAmount.debouncedBn, inputToken?.decimals, vaultAPR])

  const standardAssetValue = useReadContract({
    address: vaultAddress,
    abi: erc4626Abi,
    functionName: 'convertToAssets',
    args: [normalizedExpectedOut],
    chainId,
    query: { enabled: !!vaultUserData.erc4626 && normalizedExpectedOut > 0n, refetchInterval: 15_000 }
  })

  const expectedOutInAsset = useMemo(() => {
    if (vaultUserData.erc4626) return standardAssetValue.data ?? 0n
    if (normalizedExpectedOut === 0n || !pricePerShare || depositAmount.bn === 0n) return 0n
    return (normalizedExpectedOut * pricePerShare) / 10n ** BigInt(vaultDecimals)
  }, [
    normalizedExpectedOut,
    vaultDecimals,
    pricePerShare,
    depositAmount.bn,
    vaultUserData.erc4626,
    standardAssetValue.data
  ])

  const minExpectedOutInAsset = useMemo(() => {
    if (vaultUserData.erc4626) return standardAssetValue.data ?? 0n
    if (normalizedMinExpectedOut === 0n || !pricePerShare || depositAmount.bn === 0n) return 0n
    return (normalizedMinExpectedOut * pricePerShare) / 10n ** BigInt(vaultDecimals)
  }, [
    normalizedMinExpectedOut,
    vaultDecimals,
    pricePerShare,
    depositAmount.bn,
    vaultUserData.erc4626,
    standardAssetValue.data
  ])

  const inputTokenPrice =
    inputToken?.address && inputToken?.chainId
      ? getUsdPrice({ address: toAddress(inputToken.address), chainId: inputToken.chainId })
      : 0

  const outputTokenPrice =
    depositToken !== assetAddress && assetToken?.address && assetToken?.chainId
      ? getUsdPrice({ address: toAddress(assetToken.address), chainId: assetToken.chainId })
      : 0

  const assetTokenPrice =
    assetToken?.address && assetToken?.chainId
      ? getUsdPrice({ address: toAddress(assetToken.address), chainId: assetToken.chainId })
      : 0

  const hasInputTokenPrice = inputTokenPrice > 0
  const hasAssetTokenPrice = assetTokenPrice > 0

  // ENSO slippage is calibrated from USD price impact, so re-arm the second
  // quote pass once those price inputs resolve after a cold load.
  const ensoSlippageCalibrationKey = useMemo(
    () =>
      [
        sourceChainId,
        vault?.chainId ?? chainId,
        depositToken,
        destinationToken,
        account ?? 'no-account',
        depositAmount.debouncedBn.toString(),
        zapSlippage,
        hasInputTokenPrice,
        hasAssetTokenPrice
      ].join(':'),
    [
      account,
      chainId,
      depositAmount.debouncedBn,
      depositToken,
      destinationToken,
      hasAssetTokenPrice,
      hasInputTokenPrice,
      sourceChainId,
      vault?.chainId,
      zapSlippage
    ]
  )

  useEffect(() => {
    setEnsoQuoteRequest({ purpose: 'calibration', slippagePercentage: 0 })
  }, [ensoSlippageCalibrationKey])

  useEffect(() => {
    if (!runtime.assets.isDevelopment) {
      return
    }

    bootstrapEnsoQuoteDebugRef.current = null
    lastBootstrapEnsoQuoteDebugKeyRef.current = null
    lastProtectedEnsoQuoteDebugKeyRef.current = null
  }, [ensoSlippageCalibrationKey])

  const depositValueInfo = useMemo(
    () =>
      calculateDepositValueInfo({
        depositAmountBn: depositAmount.bn,
        inputTokenDecimals: inputToken?.decimals ?? 18,
        inputTokenUsdPrice: inputTokenPrice,
        normalizedVaultShares: normalizedExpectedOut,
        normalizedMinVaultShares: normalizedMinExpectedOut,
        vaultDecimals,
        pricePerShare: pricePerShare || 0n,
        assetTokenDecimals: assetToken?.decimals ?? 18,
        assetUsdPrice: assetTokenPrice
      }),
    [
      depositAmount.bn,
      inputToken?.decimals,
      inputTokenPrice,
      normalizedExpectedOut,
      normalizedMinExpectedOut,
      vaultDecimals,
      pricePerShare,
      assetToken?.decimals,
      assetTokenPrice
    ]
  )
  const depositQuoteDisplay = useMemo(
    () => ({
      expectedVaultShares: activeFlow.periphery.minExpectedOut,
      vaultShareValueInAsset: depositValueInfo.minVaultShareValueInAsset,
      vaultShareValueUsdRaw: depositValueInfo.minVaultShareValueUsdRaw,
      convertedVaultShares: normalizedMinExpectedOut,
      expectedOutInAsset,
      minExpectedOutInAsset,
      routeHasSwap: ensoRouteHasSwap
    }),
    [
      activeFlow.periphery.minExpectedOut,
      depositValueInfo.minVaultShareValueInAsset,
      depositValueInfo.minVaultShareValueUsdRaw,
      ensoRouteHasSwap,
      expectedOutInAsset,
      minExpectedOutInAsset,
      normalizedMinExpectedOut
    ]
  )
  const protectedEnsoQuote = useProtectedEnsoQuoteState({
    stateKey: ensoSlippageCalibrationKey,
    isEnsoRoute,
    isCrossChain,
    amount: depositAmount.debouncedBn,
    quoteRequest: ensoQuoteRequest,
    requestExecutionQuote,
    isLoadingQuote,
    userTolerancePercentage: zapSlippage,
    localPriceImpactPercentage: depositValueInfo.priceImpactPercentage,
    localWorstCasePriceImpactPercentage: depositValueInfo.worstCasePriceImpactPercentage,
    hasIncompleteUsdValuation: depositValueInfo.hasIncompleteUsdValuation,
    ensoPriceImpact: activeFlow.periphery.priceImpact,
    expectedOut: activeFlow.periphery.expectedOut,
    minExpectedOut: activeFlow.periphery.minExpectedOut,
    quote: getProtectedEnsoQuoteCandidate({
      isEnsoRoute,
      purpose: ensoQuoteRequest.purpose,
      tx: activeFlow.periphery.tx
    }),
    display: depositQuoteDisplay
  })
  const {
    desiredSlippage: desiredEnsoQuoteSlippage,
    ensoPriceImpactPercentage,
    estimatedPriceImpactPercentage,
    worstCaseRouteImpactPercentage,
    priceImpactInfo,
    isPreparing: isPreparingEnsoQuote,
    isDisplayLoading: isDisplayLoadingEnsoQuote,
    isWaitingForProtectedQuote: isWaitingForProtectedEnsoQuote,
    canExecute: canExecuteProtectedEnsoQuote,
    executableTx: executableEnsoTx
  } = protectedEnsoQuote

  useEffect(() => {
    if (
      !runtime.assets.isDevelopment ||
      routeType !== 'ENSO' ||
      isLoadingQuote ||
      depositAmount.isDebouncing ||
      depositAmount.debouncedBn === 0n ||
      (activeFlow.periphery.expectedOut === 0n && activeFlow.periphery.minExpectedOut === 0n)
    ) {
      return
    }

    const quoteSummary = {
      calibrationKey: ensoSlippageCalibrationKey,
      requestSlippagePercentage: ensoQuoteSlippage,
      desiredProtectedSlippagePercentage: desiredEnsoQuoteSlippage,
      userTolerancePercentage: zapSlippage,
      inputAmountRaw: depositAmount.debouncedBn.toString(),
      expectedOutRaw: activeFlow.periphery.expectedOut.toString(),
      minExpectedOutRaw: activeFlow.periphery.minExpectedOut.toString(),
      normalizedExpectedOutRaw: normalizedExpectedOut.toString(),
      normalizedMinExpectedOutRaw: normalizedMinExpectedOut.toString(),
      expectedOutInAssetRaw: expectedOutInAsset.toString(),
      minExpectedOutInAssetRaw: minExpectedOutInAsset.toString(),
      localPriceImpactPercentage: depositValueInfo.priceImpactPercentage,
      ensoPriceImpactPercentage,
      selectedPriceImpactPercentage: estimatedPriceImpactPercentage,
      localWorstCasePriceImpactPercentage: depositValueInfo.worstCasePriceImpactPercentage,
      selectedWorstCasePriceImpactPercentage: worstCaseRouteImpactPercentage,
      inputTokenSymbol: inputToken?.symbol,
      destinationTokenSymbol: assetToken?.symbol
    }

    if (ensoQuoteRequest.purpose === 'calibration') {
      const bootstrapLogKey = [
        ensoSlippageCalibrationKey,
        activeFlow.periphery.expectedOut.toString(),
        activeFlow.periphery.minExpectedOut.toString()
      ].join(':')

      if (lastBootstrapEnsoQuoteDebugKeyRef.current === bootstrapLogKey) {
        return
      }

      bootstrapEnsoQuoteDebugRef.current = quoteSummary
      lastBootstrapEnsoQuoteDebugKeyRef.current = bootstrapLogKey
      console.log('[ENSO][deposit] bootstrap quote', quoteSummary)
      return
    }

    const protectedLogKey = [
      ensoSlippageCalibrationKey,
      ensoQuoteSlippage.toString(),
      activeFlow.periphery.expectedOut.toString(),
      activeFlow.periphery.minExpectedOut.toString()
    ].join(':')

    if (lastProtectedEnsoQuoteDebugKeyRef.current === protectedLogKey) {
      return
    }

    lastProtectedEnsoQuoteDebugKeyRef.current = protectedLogKey
    console.log('[ENSO][deposit] protected quote comparison', {
      bootstrapQuote: bootstrapEnsoQuoteDebugRef.current,
      protectedQuote: quoteSummary,
      note: 'localPriceImpactPercentage comes from amountOut; localWorstCasePriceImpactPercentage comes from minAmountOut; selected values also include Enso priceImpact when Enso is stricter.'
    })
  }, [
    activeFlow.periphery.expectedOut,
    activeFlow.periphery.minExpectedOut,
    assetToken?.symbol,
    depositAmount.debouncedBn,
    depositAmount.isDebouncing,
    depositValueInfo.priceImpactPercentage,
    depositValueInfo.worstCasePriceImpactPercentage,
    desiredEnsoQuoteSlippage,
    ensoPriceImpactPercentage,
    ensoQuoteRequest.purpose,
    ensoQuoteSlippage,
    ensoSlippageCalibrationKey,
    estimatedPriceImpactPercentage,
    expectedOutInAsset,
    inputToken?.symbol,
    isLoadingQuote,
    minExpectedOutInAsset,
    normalizedExpectedOut,
    normalizedMinExpectedOut,
    routeType,
    worstCaseRouteImpactPercentage,
    zapSlippage
  ])

  const protectedEnsoDepositError = getProtectedEnsoQuoteError({
    blockedReason: protectedEnsoQuote.blockedReason,
    hasUnpricedQuoteError: protectedEnsoQuote.hasUnpricedQuoteError,
    isDebouncing: depositAmount.isDebouncing,
    flow: 'deposit'
  })
  const effectiveDepositError =
    vaultUserData.error ||
    (vaultUserData.erc4626 && typeof activeFlow.periphery.error === 'string'
      ? activeFlow.periphery.error
      : undefined) ||
    verifiedInputDecimals.error ||
    depositError ||
    protectedEnsoDepositError

  const {
    spenderAddress: approvalSpenderAddress,
    spenderName: approvalSpenderName,
    approvalWarning
  } = getDepositApprovalSpender({
    routeType,
    destinationToken,
    chainId: sourceChainId,
    stakingAddress: stakingDepositAddress,
    routerAddress: activeFlow.periphery.approvalSpenderAddress || activeFlow.periphery.routerAddress,
    vaultSymbol,
    stakingTokenSymbol: stakingToken?.symbol
  })
  const formattedDepositAmount = formatTAmount({ value: depositAmount.bn, decimals: inputToken?.decimals ?? 18 })
  const needsApproval = !isNativeToken && !activeFlow.periphery.isAllowanceSufficient
  const shouldDisableSetUnlimitedForAllowanceReset =
    !isNativeToken && activeFlow.periphery.allowance > 0n && requiresAllowanceResetBeforeApproval(depositToken)
  const hasSyncedDepositAmount = !depositAmount.isDebouncing && depositAmount.bn === depositAmount.debouncedBn
  const shouldBlockApprovalForAllowanceReset =
    hasSyncedDepositAmount &&
    shouldBlockDepositApprovalForAllowanceReset({
      depositToken,
      currentAllowance: activeFlow.periphery.allowance,
      requiredAmount: depositAmount.debouncedBn,
      availableBalance: inputToken?.balance.raw ?? 0n,
      needsApproval
    })
  const approvalFlowKey = useMemo(
    () =>
      [
        account,
        routeType,
        depositToken,
        destinationToken,
        sourceChainId,
        chainId,
        depositAmount.debouncedBn.toString()
      ].join(':'),
    [account, chainId, depositAmount.debouncedBn, depositToken, destinationToken, routeType, sourceChainId]
  )
  const depositIntentKey = `deposit:${approvalFlowKey}:${zapSlippage}`
  const [completedApprovalFlowKey, setCompletedApprovalFlowKey] = useState<string | null>(null)
  const hasCompletedApprovalInActiveFlow = completedApprovalFlowKey === approvalFlowKey
  const effectiveNeedsApproval = needsApproval && !hasCompletedApprovalInActiveFlow
  const currentBatchKey = `${depositIntentKey}:${capabilityKey}`
  const batchFallbackContext = useRef({ key: currentBatchKey, ready: false })
  batchFallbackContext.current = {
    key: currentBatchKey,
    ready:
      showTransactionOverlay &&
      runtime.wallet.connected &&
      !isWalletSafe &&
      runtime.chains.isConnectedToExecutionChain(runtime.wallet.chainId, sourceChainId)
  }
  const depositBatch = useMemo(() => {
    if (
      isCrossChain ||
      batchFallbackKey === currentBatchKey ||
      (!isWalletSafe && !supportsAtomicBatch) ||
      !effectiveNeedsApproval
    ) {
      return undefined
    }

    return buildDepositBatch({
      routeType,
      account,
      depositToken: toAddress(depositToken),
      amount: depositAmount.debouncedBn,
      currentAllowance: activeFlow.periphery.allowance,
      chainId: routeType === 'ENSO' ? sourceChainId : chainId,
      vaultAddress,
      stakingAddress: stakingDepositAddress,
      stakingSource,
      approvalSpenderAddress: approvalWarning ? undefined : approvalSpenderAddress,
      routerAddress: activeFlow.periphery.routerAddress ? toAddress(activeFlow.periphery.routerAddress) : undefined,
      ensoTx: executableEnsoTx
        ? {
            to: toAddress(executableEnsoTx.to),
            data: executableEnsoTx.data,
            value: executableEnsoTx.value
          }
        : undefined
    })
  }, [
    batchFallbackKey,
    currentBatchKey,
    account,
    activeFlow.periphery.allowance,
    activeFlow.periphery.routerAddress,
    approvalSpenderAddress,
    approvalWarning,
    chainId,
    depositAmount.debouncedBn,
    depositToken,
    isCrossChain,
    isWalletSafe,
    effectiveNeedsApproval,
    executableEnsoTx,
    routeType,
    sourceChainId,
    stakingDepositAddress,
    stakingSource,
    supportsAtomicBatch,
    vaultAddress
  ])

  const { actionLabel, progressLabel, pastTenseLabel } = getDepositActionCopy(routeType)
  const depositActionStep: TransactionStep = {
    id: 'deposit',
    prepare: activeFlow.actions.prepareDeposit,
    label: actionLabel,
    confirmMessage: `${progressLabel} ${formattedDepositAmount} ${inputToken?.symbol || ''}`,
    successTitle: isCrossChain ? 'Transaction Submitted' : `${actionLabel} successful!`,
    successMessage: isCrossChain
      ? `Your cross-chain ${actionLabel.toLowerCase()} has been submitted.\nIt may take a few minutes to complete on the destination chain.`
      : `You have ${pastTenseLabel} ${formattedDepositAmount} ${inputToken?.symbol || ''} into ${vaultSymbol}.`,
    isEnabled: isProtectedEnsoTransactionStepEnabled({
      canExecute: canExecuteProtectedEnsoQuote,
      prepareEnabled: activeFlow.periphery.prepareDepositEnabled
    }),
    completesFlow: true,
    showConfetti: true,
    notification: depositNotificationParams,
    settlement: activeFlow.periphery.bridgeSettlement
  }

  const currentStep = useMemo((): TransactionStep => {
    if (depositBatch) {
      return {
        id: 'deposit-batch',
        prepare: activeFlow.actions.prepareApprove,
        batch: depositBatch,
        label: `Approve & ${actionLabel}`,
        confirmMessage: `Confirm approval and ${actionLabel.toLowerCase()} in your wallet`,
        successTitle: isCrossChain ? 'Transaction Submitted' : `${actionLabel} successful!`,
        successMessage: isCrossChain
          ? `Your cross-chain ${actionLabel.toLowerCase()} has been submitted.\nIt may take a few minutes to complete on the destination chain.`
          : `You have ${pastTenseLabel} ${formattedDepositAmount} ${inputToken?.symbol || ''} into ${vaultSymbol}.`,
        isEnabled:
          !isWaitingForProtectedEnsoQuote &&
          activeFlow.periphery.prepareApproveEnabled &&
          depositBatch.calls.length > 0,
        completesFlow: true,
        showConfetti: true,
        notification: depositNotificationParams,
        settlement: activeFlow.periphery.bridgeSettlement
      }
    }

    if (effectiveNeedsApproval) {
      return {
        id: 'approve',
        prepare: activeFlow.actions.prepareApprove,
        label: 'Approve',
        confirmMessage: `Approving ${formattedDepositAmount} ${inputToken?.symbol || ''}`,
        successTitle: 'Approval successful',
        successMessage: `Approved ${formattedDepositAmount} ${inputToken?.symbol || ''}.\nReady to deposit.`,
        isEnabled: !isWaitingForProtectedEnsoQuote && activeFlow.periphery.prepareApproveEnabled,
        completesFlow: false,
        notification: approveNotificationParams
      }
    }

    return depositActionStep
  }, [
    effectiveNeedsApproval,
    activeFlow.actions.prepareApprove,
    activeFlow.actions.prepareDeposit,
    activeFlow.periphery.prepareApproveEnabled,
    activeFlow.periphery.prepareDepositEnabled,
    depositBatch,
    formattedDepositAmount,
    inputToken?.symbol,
    vaultSymbol,
    routeType,
    approveNotificationParams,
    depositNotificationParams,
    isCrossChain,
    isWaitingForProtectedEnsoQuote,
    canExecuteProtectedEnsoQuote
  ])

  const eligibleTransactionPlan =
    buildDirectApprovalPlan({
      id: depositIntentKey,
      label: getDepositActionCopy(routeType).actionLabel,
      tokenSymbol: inputToken?.symbol ?? 'Token',
      account,
      depositToken: toAddress(depositToken),
      amount: depositAmount.debouncedBn,
      chainId,
      vaultAddress,
      stakingAddress: stakingDepositAddress,
      stakingSource,
      approvalSpenderAddress: approvalWarning ? undefined : approvalSpenderAddress,
      routerAddress: activeFlow.periphery.routerAddress ? toAddress(activeFlow.periphery.routerAddress) : undefined,
      routeType,
      connectedCanonicalChainId: runtime.chains.resolveCanonicalChainId(runtime.wallet.chainId),
      isExecutionConfigured: isVaultWidgetExecutionConfigured(runtime),
      isWalletSafe,
      isEnabled: Boolean(
        currentStep?.isEnabled &&
          !currentStep.batch &&
          currentStep.prepare.isSuccess &&
          !shouldBlockApprovalForAllowanceReset
      ),
      isCrossChain,
      needsApproval: effectiveNeedsApproval
    }) ??
    buildEligibleStyledWidgetPlan({
      canonicalChainId: chainId,
      connectedCanonicalChainId: runtime.chains.resolveCanonicalChainId(runtime.wallet.chainId),
      hasBatch: Boolean(currentStep?.batch),
      id: depositIntentKey,
      isCrossChain,
      isEnabled: currentStep?.isEnabled,
      isExecutionConfigured: isVaultWidgetExecutionConfigured(runtime),
      isPermit: Boolean(currentStep?.isPermit),
      isWalletSafe,
      label: currentStep?.label ?? 'Deposit',
      mode: 'deposit',
      needsApproval: effectiveNeedsApproval,
      prepare: currentStep?.prepare,
      routeType
    })

  const directPlanSteps = {
    'approve-0': { ...currentStep, id: 'approve-0' },
    deposit: depositActionStep
  }

  const analyticsContext: TWidgetAnalyticsContext = {
    action: routeType === 'DIRECT_STAKE' ? 'stake' : 'deposit',
    route:
      routeType === 'ENSO'
        ? 'enso_zap_in'
        : routeType === 'YBOLD_ZAPPER'
          ? 'ybold_zap_in'
          : activeFlow.periphery.routerAddress?.toLowerCase() === YVUSD_LOCKED_ZAP_ADDRESS.toLowerCase()
            ? 'yvusd_locked_zap_in'
            : routeType.toLowerCase(),
    source_chain: sourceChainId,
    destination_chain: chainId,
    approval_required: effectiveNeedsApproval,
    batch_capability: isWalletSafe ? 'safe' : batchCapability,
    batch_reason: getBatchReason({
      approvalRequired: effectiveNeedsApproval,
      capability: isWalletSafe ? 'safe' : batchCapability,
      hasBatch: Boolean(depositBatch)
    })
  }

  const handleOpenTransactionOverlay = useCallback(() => {
    setActiveTransactionPlan(eligibleTransactionPlan)
    setShowTransactionOverlay(true)
  }, [eligibleTransactionPlan])

  const handleCloseTransactionOverlay = useCallback(() => {
    setShowTransactionOverlay(false)
    setActiveTransactionPlan(undefined)
  }, [])

  const { fetchMaxQuote, isFetching: isFetchingMaxQuote } = useFetchMaxQuote({
    isNativeToken,
    account,
    balance: inputToken?.balance.raw,
    decimals: inputToken?.decimals ?? 18,
    depositToken,
    destinationToken,
    sourceChainId,
    chainId,
    slippage: zapSlippage,
    inputTokenUsdPrice: inputTokenPrice,
    assetTokenUsdPrice: assetTokenPrice,
    pricePerShare: pricePerShare || 0n,
    vaultDecimals,
    assetTokenDecimals: assetToken?.decimals ?? 18,
    vaultAddress,
    stakingAddress: stakingDepositAddress,
    stakingSource,
    onResult: setDepositInput
  })

  const depositRefreshTargets = useMemo(() => {
    const targets = [
      { address: depositToken, chainId: sourceChainId },
      { address: vaultAddress, chainId: chainId }
    ]
    if (stakingDepositAddress) {
      targets.push({ address: stakingDepositAddress, chainId: chainId })
    }
    return targets
  }, [chainId, depositToken, sourceChainId, stakingDepositAddress, vaultAddress])

  // Called by TransactionOverlay after the final tx confirms on-chain. Cross-chain
  // deposits refresh only the spent source asset here; the host bridge tracker
  // refreshes destination assets after delivery.
  const handleDepositTransactionSuccess = useCallback(
    async (_stepId: string) => {
      if (isCrossChain) {
        await refreshWalletBalances([{ address: depositToken, chainId: sourceChainId }])
        return
      }
      await Promise.all([Promise.resolve(refetchVaultUserData()), refreshWalletBalances(depositRefreshTargets)])
    },
    [depositRefreshTargets, depositToken, isCrossChain, refreshWalletBalances, refetchVaultUserData, sourceChainId]
  )

  const refetchActiveAllowance = activeFlow.periphery.refetchAllowance
  const handleTransactionStepSuccess = useCallback(
    (stepId: string) =>
      handleDepositStepSuccess({
        stepId,
        approvalFlowKey,
        requiredAllowance: depositAmount.debouncedBn,
        refetchAllowance: refetchActiveAllowance,
        completeApprovalFlow: setCompletedApprovalFlowKey
      }),
    [approvalFlowKey, depositAmount.debouncedBn, refetchActiveAllowance]
  )
  const handleApprovalOverlayDone = useCallback(async () => {
    try {
      await refetchActiveAllowance?.()
    } catch (error) {
      console.warn('[WidgetDeposit] Failed to refetch allowance after approval update', error)
    }
    setCompletedApprovalFlowKey(null)
    setApprovalRouteRefreshKey((current) => current + 1)
  }, [refetchActiveAllowance])

  const openApprovalOverlay = useCallback(() => {
    setDisableApprovalOverlaySetUnlimited(shouldDisableSetUnlimitedForAllowanceReset)
    setShowApprovalOverlay(true)
  }, [shouldDisableSetUnlimitedForAllowanceReset])

  const openApprovalResetOverlay = useCallback(() => {
    setDisableApprovalOverlaySetUnlimited(true)
    setShowApprovalOverlay(true)
  }, [])

  const closeApprovalOverlay = useCallback(() => {
    setShowApprovalOverlay(false)
    setDisableApprovalOverlaySetUnlimited(false)
  }, [])

  const handleDepositSuccess = useCallback(
    (analytics?: VaultWidgetAnalyticsProperties) => {
      const amountToDeposit = formatUnits(depositAmount.bn, inputToken?.decimals ?? 18)
      const priceUsd = inputTokenPrice
      const valueUsd = Number(amountToDeposit) * inputTokenPrice

      trackEvent('deposit', {
        props: {
          chainID: String(chainId),
          vaultAddress,
          vaultSymbol,
          amountToDeposit,
          tokenAddress: toAddress(depositToken),
          tokenSymbol: inputToken?.symbol || '',
          priceUsd: String(priceUsd),
          valueUsd: String(valueUsd),
          isZap: String(
            routeType === 'ENSO' || routeType.startsWith('YBOLD_ZAPPER') || analytics?.route === 'yvusd_locked_zap_in'
          ),
          ...analytics,
          action: 'deposit'
        }
      })

      setCompletedApprovalFlowKey(null)
      setDepositInput('')
      if (forceStake && routeType === 'DIRECT_STAKE') {
        setSelectedToken(assetAddress)
        setSelectedChainId(undefined)
      }
      onDepositSuccess?.()
    },
    [
      depositAmount.bn,
      inputToken?.decimals,
      inputToken?.symbol,
      inputTokenPrice,
      trackEvent,
      chainId,
      vaultAddress,
      vaultSymbol,
      depositToken,
      routeType,
      forceStake,
      assetAddress,
      setDepositInput,
      onDepositSuccess
    ]
  )

  const handleTokenChange = useCallback(
    (address: `0x${string}`, tokenChainId?: number) => {
      setDepositInput('')
      setSelectedToken(address)
      setSelectedChainId(tokenChainId)
      onUserTokenSelectionChange?.(address, tokenChainId ?? chainId)
      setShowTokenSelector(false)
    },
    [chainId, onUserTokenSelectionChange, setDepositInput]
  )

  const showYBoldAutoStakeWarning =
    !forceStake &&
    !isAutoStakingEnabled &&
    isAddressEqual(vaultAddress, YBOLD_VAULT_ADDRESS) &&
    Boolean(stakingDepositAddress && isAddressEqual(stakingDepositAddress, YBOLD_STAKING_ADDRESS))

  useEffect(
    () => () => {
      if (yBoldAutoStakeWarningTimeoutRef.current) {
        clearTimeout(yBoldAutoStakeWarningTimeoutRef.current)
      }
      if (yBoldAutoStakeWarningExitTimeoutRef.current) {
        clearTimeout(yBoldAutoStakeWarningExitTimeoutRef.current)
      }
    },
    []
  )

  useEffect(() => {
    if (!showYBoldAutoStakeWarning) return

    if (yBoldAutoStakeWarningTimeoutRef.current) {
      clearTimeout(yBoldAutoStakeWarningTimeoutRef.current)
      yBoldAutoStakeWarningTimeoutRef.current = null
    }
    if (yBoldAutoStakeWarningExitTimeoutRef.current) {
      clearTimeout(yBoldAutoStakeWarningExitTimeoutRef.current)
      yBoldAutoStakeWarningExitTimeoutRef.current = null
    }
    setIsYBoldAutoStakeWarningDismissing(false)
    setIsYBoldAutoStakeWarningExiting(false)
  }, [showYBoldAutoStakeWarning])

  const handleYBoldAutoStakeToggle = useCallback(() => {
    const nextIsAutoStakingEnabled = !isAutoStakingEnabled
    setIsAutoStakingEnabled(nextIsAutoStakingEnabled)

    if (nextIsAutoStakingEnabled && showYBoldAutoStakeWarning) {
      setIsYBoldAutoStakeWarningDismissing(true)
      setIsYBoldAutoStakeWarningExiting(false)
      if (yBoldAutoStakeWarningTimeoutRef.current) {
        clearTimeout(yBoldAutoStakeWarningTimeoutRef.current)
      }
      if (yBoldAutoStakeWarningExitTimeoutRef.current) {
        clearTimeout(yBoldAutoStakeWarningExitTimeoutRef.current)
      }
      yBoldAutoStakeWarningExitTimeoutRef.current = setTimeout(() => {
        setIsYBoldAutoStakeWarningExiting(true)
        yBoldAutoStakeWarningExitTimeoutRef.current = null
        yBoldAutoStakeWarningTimeoutRef.current = setTimeout(() => {
          setIsYBoldAutoStakeWarningDismissing(false)
          setIsYBoldAutoStakeWarningExiting(false)
          yBoldAutoStakeWarningTimeoutRef.current = null
        }, 300)
      }, 1000)
      return
    }

    if (yBoldAutoStakeWarningTimeoutRef.current) {
      clearTimeout(yBoldAutoStakeWarningTimeoutRef.current)
      yBoldAutoStakeWarningTimeoutRef.current = null
    }
    if (yBoldAutoStakeWarningExitTimeoutRef.current) {
      clearTimeout(yBoldAutoStakeWarningExitTimeoutRef.current)
      yBoldAutoStakeWarningExitTimeoutRef.current = null
    }
    setIsYBoldAutoStakeWarningDismissing(false)
    setIsYBoldAutoStakeWarningExiting(false)
  }, [isAutoStakingEnabled, setIsAutoStakingEnabled, showYBoldAutoStakeWarning])

  if (isLoadingVaultData && !showTransactionOverlay) {
    return (
      <WidgetLoadingSkeleton
        title={titleOverride ?? 'Deposit'}
        actions={headerActions}
        disableBorderRadius={disableBorderRadius}
      />
    )
  }

  // ============================================================================
  // Render
  // ============================================================================
  const isSettingsVisible = !!account && !!isSettingsOpen
  const onAllowanceClick =
    !isNativeToken && activeFlow.periphery.allowance > 0n
      ? (): void => {
          setDepositInput(formatUnits(activeFlow.periphery.allowance, inputToken?.decimals ?? 18))
        }
      : undefined
  const displayedExpectedVaultShares = isEnsoRoute
    ? protectedEnsoQuote.display.expectedVaultShares
    : activeFlow.periphery.expectedOut
  const displayedVaultShareValueInAsset = isEnsoRoute
    ? protectedEnsoQuote.display.vaultShareValueInAsset
    : vaultUserData.erc4626
      ? expectedOutInAsset
      : depositValueInfo.vaultShareValueInAsset
  const displayedVaultShareValueUsdRaw = isEnsoRoute
    ? protectedEnsoQuote.display.vaultShareValueUsdRaw
    : vaultUserData.erc4626
      ? Number(formatUnits(expectedOutInAsset, assetToken?.decimals ?? 18)) * assetTokenPrice
      : depositValueInfo.vaultShareValueUsdRaw
  const displayedPriceImpactPercentage = isEnsoRoute
    ? worstCaseRouteImpactPercentage
    : depositValueInfo.priceImpactPercentage
  const displayedShouldHighlightPriceImpact =
    isEnsoRoute && (priceImpactInfo.isAboveTolerance || priceImpactInfo.isBlocking)
  const displayedConvertedVaultShares = isEnsoRoute
    ? protectedEnsoQuote.display.convertedVaultShares
    : normalizedExpectedOut
  const displayedEnsoRouteHasSwap = isEnsoRoute ? protectedEnsoQuote.display.routeHasSwap : false
  const shouldRevealEnsoRouteDetails = !isEnsoRoute || !isDisplayLoadingEnsoQuote
  const shouldShowShareConversion =
    willReceiveStakedShares && displayedExpectedVaultShares !== displayedConvertedVaultShares

  const detailsSection = detailsContent ? (
    detailsContent
  ) : hideDetails ? null : (
    <DepositDetails
      showAnnualReturn={vaultAPR !== undefined}
      showShareValue={!vaultUserData.erc4626 || (!standardAssetValue.isError && standardAssetValue.data !== undefined)}
      depositAmountBn={depositAmount.bn}
      inputTokenSymbol={inputToken?.symbol}
      inputTokenDecimals={inputToken?.decimals ?? 18}
      inputTokenUsdPrice={inputTokenPrice}
      routeType={routeType}
      isSwap={shouldRevealEnsoRouteDetails && displayedEnsoRouteHasSwap}
      usesMinExpectedOut={isEnsoRoute}
      isLoadingQuote={isEnsoRoute ? isDisplayLoadingEnsoQuote : isLoadingQuote}
      isQuoteStale={depositAmount.isDebouncing || depositAmount.bn !== depositAmount.debouncedBn}
      expectedOutInAsset={isEnsoRoute ? protectedEnsoQuote.display.expectedOutInAsset : expectedOutInAsset}
      minExpectedOutInAsset={isEnsoRoute ? protectedEnsoQuote.display.minExpectedOutInAsset : minExpectedOutInAsset}
      assetTokenSymbol={assetToken?.symbol}
      assetTokenDecimals={assetToken?.decimals ?? 18}
      expectedVaultShares={displayedExpectedVaultShares}
      vaultDecimals={vaultDecimals}
      sharesDisplayDecimals={sharesDecimals}
      pricePerShare={pricePerShare || 0n}
      assetUsdPrice={assetTokenPrice}
      vaultShareValueInAsset={displayedVaultShareValueInAsset}
      vaultShareValueUsdRaw={displayedVaultShareValueUsdRaw}
      expectedPriceImpactPercentage={estimatedPriceImpactPercentage}
      priceImpactPercentage={displayedPriceImpactPercentage}
      shouldHighlightPriceImpact={displayedShouldHighlightPriceImpact}
      willReceiveStakedShares={willReceiveStakedShares}
      vaultSharesLabel={vaultSharesLabel}
      onShowVaultSharesModal={() => setShowVaultSharesModal(true)}
      onShowVaultShareValueModal={() => setShowVaultShareValueModal(true)}
      estimatedAnnualReturn={estimatedAnnualReturn}
      onShowAnnualReturnModal={() => setShowAnnualReturnModal(true)}
      allowance={!isNativeToken ? activeFlow.periphery.allowance : undefined}
      allowanceTokenDecimals={!isNativeToken ? (inputToken?.decimals ?? 18) : undefined}
      allowanceTokenSymbol={!isNativeToken ? inputToken?.symbol : undefined}
      approvalSpenderName={approvalSpenderName}
      isApprovalLoading={isEnsoRoute && isDisplayLoadingEnsoQuote && !isNativeToken}
      onAllowanceClick={onAllowanceClick}
      onShowApprovalOverlay={!isNativeToken && approvalSpenderAddress ? openApprovalOverlay : undefined}
    />
  )

  const priceImpactWarning = (
    <PriceImpactWarning
      percentage={priceImpactInfo.percentage}
      userTolerancePercentage={zapSlippage}
      isBlocking={priceImpactInfo.isBlocking}
      isLoading={isEnsoRoute ? isDisplayLoadingEnsoQuote : isLoadingQuote}
      isDebouncing={depositAmount.isDebouncing}
      isAmountSynced={depositAmount.bn === depositAmount.debouncedBn}
      hasAmount={depositAmount.bn > 0n}
    />
  )
  const approvalResetWarning = shouldBlockApprovalForAllowanceReset ? (
    <ApprovalResetWarning
      tokenSymbol={inputToken?.symbol}
      spenderName={approvalSpenderName}
      onManageApproval={openApprovalResetOverlay}
    />
  ) : null
  const shouldRenderYBoldAutoStakeWarning = showYBoldAutoStakeWarning || isYBoldAutoStakeWarningDismissing
  const isYBoldAutoStakeToggleOn = isAutoStakingEnabled || isYBoldAutoStakeWarningDismissing
  const yBoldAutoStakeWarning = shouldRenderYBoldAutoStakeWarning ? (
    <div
      className={cl(
        'rounded-lg border border-primary/80 bg-surface-tertiary/80 px-3 py-2 text-sm text-text-primary transition-all duration-300 ease-out',
        isYBoldAutoStakeWarningExiting
          ? 'pointer-events-none -translate-y-1 scale-[0.98] opacity-0'
          : 'translate-y-0 scale-100 opacity-100'
      )}
    >
      <div className="flex items-center justify-between gap-5">
        <p className="text-sm leading-5 text-text-primary">
          <span className="font-semibold">Automatic staking off.</span>
          <span className="block">If this is not intentional, turn it on by clicking the toggle to the right.</span>
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={isYBoldAutoStakeToggleOn}
          aria-label="Toggle automatic staking"
          disabled={isYBoldAutoStakeWarningDismissing}
          onClick={handleYBoldAutoStakeToggle}
          className={cl(
            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors',
            isYBoldAutoStakeToggleOn
              ? 'border-blue-600 bg-blue-600'
              : 'border-text-primary/30 bg-text-primary/15 shadow-inner hover:bg-text-primary/20'
          )}
        >
          <span
            className={cl(
              'inline-block h-4 w-4 rounded-full border bg-surface shadow-sm transition-transform',
              isYBoldAutoStakeToggleOn
                ? 'border-border'
                : 'border-text-primary/30 [html[data-theme=blue-dark]_&]:bg-white [html[data-theme=dark]_&]:bg-white [html[data-theme=midnight]_&]:bg-white [html[data-theme=soft-dark]_&]:bg-white',
              isYBoldAutoStakeToggleOn ? 'translate-x-6' : 'translate-x-1'
            )}
          />
        </button>
      </div>
    </div>
  ) : null

  const showActionRow = !hideActionButton || !!onOpenSettings
  const showSettingsButton = !!account && !!onOpenSettings
  const depositButtonLabel = getDepositButtonLabel(
    isPreparingEnsoQuote,
    effectiveNeedsApproval,
    routeType,
    actionLabelOverride
  )
  const isCurrentStepWaitingForPrepare = Boolean(
    currentStep &&
      currentStep.isEnabled !== false &&
      !currentStep.batch &&
      !currentStep.isPermit &&
      !currentStep.prepare.isSuccess &&
      !currentStep.prepare.isError
  )
  const isDepositButtonBusy =
    !shouldBlockApprovalForAllowanceReset && (isPreparingEnsoQuote || isCurrentStepWaitingForPrepare)
  const isDepositButtonDisabled =
    !!effectiveDepositError ||
    depositAmount.bn === 0n ||
    isPreparingEnsoQuote ||
    depositAmount.isDebouncing ||
    (shouldStakeDeposit && isVerifyingStaking) ||
    (forceStake && !stakingDepositAddress) ||
    shouldBlockApprovalForAllowanceReset ||
    isCurrentStepWaitingForPrepare ||
    (effectiveNeedsApproval && !activeFlow.periphery.prepareApproveEnabled) ||
    (!effectiveNeedsApproval && !activeFlow.periphery.prepareDepositEnabled) ||
    (isEnsoRoute && (priceImpactInfo.isBlocking || priceImpactInfo.isAboveTolerance))

  const actionRow = showActionRow ? (
    <div className="flex flex-col gap-3">
      {approvalResetWarning}
      {priceImpactWarning}
      {contentAboveButton}
      {yBoldAutoStakeWarning}
      <div className="flex items-center gap-2">
        <div className="flex-1">
          {hideActionButton ? null : !account ? (
            <Button
              data-wallet-entry="widget"
              onClick={openLoginModal}
              variant="filled"
              className="w-full"
              classNameOverride="yearn--button--nextgen w-full"
            >
              Connect Wallet
            </Button>
          ) : (
            <Button
              onClick={handleOpenTransactionOverlay}
              variant={isDepositButtonBusy ? 'busy' : 'filled'}
              isBusy={isDepositButtonBusy}
              disabled={isDepositButtonDisabled}
              className="w-full"
              classNameOverride="yearn--button--nextgen w-full"
            >
              {depositButtonLabel}
            </Button>
          )}
        </div>
        {showSettingsButton ? (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open transaction settings"
            aria-pressed={isSettingsOpen}
            className={cl(
              'flex items-center justify-center rounded-md border border-transparent px-3 py-2 text-text-secondary transition-all duration-200',
              'min-h-11',
              isSettingsOpen
                ? 'bg-surface text-text-primary !border-border'
                : 'bg-surface-secondary hover:bg-surface hover:text-text-primary'
            )}
          >
            <IconSettings className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  ) : null

  return (
    <div
      className={cl('flex flex-col relative h-full', {
        'border border-border': !hideContainerBorder,
        'rounded-lg': !hideContainerBorder && !disableBorderRadius
      })}
      data-tour="vault-detail-deposit-widget"
    >
      <WidgetHeader title={titleOverride ?? 'Deposit'} actions={headerActions} />
      <div className="flex flex-col flex-1 p-6 pt-2 gap-3">
        {/* Amount Section */}
        <InputTokenAmount
          input={depositInput}
          title="Amount"
          placeholder="0.00"
          balance={availableDeposit}
          decimals={inputToken?.decimals}
          symbol={inputToken?.symbol}
          disabled={isFetchingMaxQuote}
          isMaxButtonLoading={isFetchingMaxQuote}
          onMaxClick={isNativeToken && routeType === 'ENSO' ? fetchMaxQuote : undefined}
          openLoginModal={openLoginModal}
          errorMessage={effectiveDepositError || undefined}
          showTokenSelector={canOpenTokenSelector}
          inputTokenUsdPrice={inputTokenPrice}
          outputTokenUsdPrice={outputTokenPrice}
          tokenAddress={inputTokenLogoAddress}
          tokenChainId={inputTokenLogoChainID}
          tokenLogoURI={inputTokenLogoURI}
          onTokenSelectorClick={canOpenTokenSelector ? openTokenSelector : undefined}
        />

        {contentBelowInput}

        {shouldCollapseDetails ? (
          <>
            <button
              type="button"
              onClick={() => setIsDetailsPanelOpen(true)}
              aria-expanded={isDetailsPanelOpen}
              className="flex w-full items-center justify-between gap-3 border border-border rounded-lg bg-surface-secondary px-4 py-3 text-sm font-semibold text-text-primary transition-colors hover:bg-surface"
            >
              <span>Your Transaction Details</span>
              <IconChevron className="size-4 text-text-secondary" direction="right" />
            </button>
            {actionRow}
          </>
        ) : (
          <>
            {/* Details Section */}
            {detailsSection}

            {/* Action Button */}
            {actionRow}
          </>
        )}
      </div>

      {shouldCollapseDetails && isDetailsPanelOpen ? (
        <div className="absolute inset-0 z-10 bg-surface rounded-lg flex flex-col">
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-border">
            <span className="text-base font-semibold text-text-primary">Your Transaction Details</span>
            <button
              type="button"
              onClick={() => setIsDetailsPanelOpen(false)}
              aria-label="Close transaction details"
              className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
            >
              <IconCross className="size-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">{detailsSection}</div>
          <div className="border-t border-border px-6 py-6">{actionRow}</div>
        </div>
      ) : null}

      {onOpenSettings ? (
        <SettingsPanel isActive={isSettingsVisible} onClose={onOpenSettings} variant="overlay" />
      ) : null}

      {/* Transaction Overlay */}
      <TransactionOverlay
        key={batchFallbackKey ?? 'default'}
        analyticsContext={analyticsContext}
        isOpen={showTransactionOverlay}
        onClose={handleCloseTransactionOverlay}
        onBatchUnsupported={async () => {
          await disableBatch()
          if (batchFallbackContext.current.key !== currentBatchKey || !batchFallbackContext.current.ready)
            throw new Error('Your wallet or transaction changed. Close and review again.')
          setActiveTransactionPlan(undefined)
          setBatchFallbackKey(currentBatchKey)
        }}
        plan={activeTransactionPlan}
        lifecycleRecipe={{
          id: depositIntentKey,
          previousIntentIds: [`deposit:${approvalFlowKey}`],
          chainId: sourceChainId,
          settlement: isCrossChain
            ? (activeFlow.periphery.bridgeSettlement ?? {
                provider: 'enso',
                destinationChainId: chainId,
                protocols: [],
                coverage: 'incomplete',
                legs: []
              })
            : undefined,
          steps: depositBatch
            ? [{ id: 'deposit-batch', label: currentStep.label }]
            : [
                ...(effectiveNeedsApproval ? [{ id: 'approve', label: 'Approve' }] : []),
                { id: 'deposit', label: actionLabel }
              ]
        }}
        planSteps={activeTransactionPlan?.steps.some((step) => step.kind === 'approve') ? directPlanSteps : undefined}
        step={currentStep}
        isLastStep={!effectiveNeedsApproval}
        deferOnAllCompleteUntilClose={deferSuccessEffectsUntilClose}
        deferOnAllCompleteUntilConfettiEnd={deferSuccessEffectsUntilConfettiEnd}
        autoContinueToNextStep
        autoContinueStepIds={['approve', 'permit']}
        onStepSuccess={handleTransactionStepSuccess}
        onBeforeSuccess={handleDepositTransactionSuccess}
        onAllComplete={handleDepositSuccess}
      />

      {/* Modals */}
      <VaultSharesOverlay
        isOpen={showVaultSharesModal}
        onClose={() => setShowVaultSharesModal(false)}
        depositTokenSymbol={inputToken?.symbol || ''}
        vaultAssetSymbol={assetToken?.symbol || ''}
        vaultSymbol={vaultSymbol}
        stakingTokenSymbol={stakingToken?.symbol}
        expectedShares={
          displayedExpectedVaultShares > 0n ? formatWidgetValue(displayedExpectedVaultShares, sharesDecimals) : '0'
        }
        stakingAddress={stakingDepositAddress}
        isAutoStakingEnabled={isAutoStakingEnabled}
        isZap={routeType === 'ENSO' && selectedToken !== assetAddress}
        routeType={routeType}
      />

      {vaultAPR !== undefined && (
        <AnnualReturnOverlay
          isOpen={showAnnualReturnModal}
          onClose={() => setShowAnnualReturnModal(false)}
          depositAmount={formatWidgetValue(depositAmount.debouncedBn, inputToken?.decimals ?? 18)}
          tokenSymbol={inputToken?.symbol}
          estimatedReturn={formatWidgetValue(estimatedAnnualReturn)}
          currentAPR={vaultAPR}
        />
      )}

      <VaultShareValueOverlay
        isOpen={showVaultShareValueModal}
        onClose={() => setShowVaultShareValueModal(false)}
        sharesAmount={formatWidgetValue(displayedExpectedVaultShares, sharesDecimals)}
        sharesLabel={receivedSharesLabel}
        shareValue={formatWidgetValue(displayedVaultShareValueInAsset, assetToken?.decimals ?? 18)}
        assetSymbol={assetToken?.symbol || ''}
        usdValue={assetTokenPrice > 0 ? formatWidgetValue(displayedVaultShareValueUsdRaw) : undefined}
        showShareConversion={shouldShowShareConversion}
        convertedVaultSharesAmount={
          shouldShowShareConversion ? formatWidgetValue(displayedConvertedVaultShares, vaultDecimals) : undefined
        }
      />

      {approvalSpenderAddress && hasVerifiedInputDecimals ? (
        <ApprovalOverlay
          isOpen={showApprovalOverlay}
          onClose={closeApprovalOverlay}
          onDone={handleApprovalOverlayDone}
          disableSetUnlimited={disableApprovalOverlaySetUnlimited}
          tokenSymbol={inputToken?.symbol || ''}
          tokenAddress={toAddress(depositToken)}
          tokenDecimals={inputDecimals}
          spenderAddress={approvalSpenderAddress}
          spenderName={approvalSpenderName || 'Vault'}
          chainId={sourceChainId}
          currentAllowance={formatWidgetAllowance(activeFlow.periphery.allowance, inputDecimals) || '0'}
          approvalWarning={approvalWarning}
        />
      ) : null}

      {showTokenSelector ? (
        <TokenSelectorOverlay
          onClose={() => setShowTokenSelector(false)}
          onChange={handleTokenChange}
          mode={'deposit'}
          chainId={sourceChainId}
          value={selectedToken}
          priorityTokens={{ [chainId]: [assetAddress] }}
          topTokens={tokenSelectorTopTokens}
          excludeTokens={tokenSelectorExcludedTokens}
          extraTokens={tokenSelectorExtraTokens}
          assetAddress={assetAddress}
          assetChainId={chainId}
          vaultAddress={vaultAddress}
          stakingAddress={stakingAddress}
        />
      ) : null}
    </div>
  )
}
