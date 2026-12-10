import { useTokenAllowance } from '@pages/vaults/hooks/useTokenAllowance'
import type { MigrateRouteType, UseMigrateFlowReturn } from '@pages/vaults/types'
import { ERC_4626_ROUTER_ABI } from '@shared/contracts/abi/erc4626Router.abi'
import { ZAP_VE_CRV_ABI } from '@shared/contracts/abi/zapVeCRV.abi'
import { type AppUseSimulateContractReturnType, usePublicClient, useSimulateContract } from '@shared/hooks/useAppWagmi'
import { detectPermitType, type PermitType, type TPermitSignature } from '@shared/hooks/usePermit'
import { getMigratorConfig, type MigratorConfig } from '@shared/utils/migratorRegistry'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { type Address, encodeFunctionData, erc20Abi, erc4626Abi, type PublicClient, parseAbi } from 'viem'
import { YEARN_4626_ROUTER } from '@/components/shared/utils'

// Default permit deadline: 20 minutes from now
const DEFAULT_PERMIT_DEADLINE_MINUTES = 20
const DEFAULT_MIGRATION_MIN_SHARES_OUT = 0n
const MIGRATION_MIN_SHARES_OUT_BPS = 9950n
const V2_VAULT_PRICE_ABI = parseAbi([
  'function pricePerShare() view returns (uint256)',
  'function decimals() view returns (uint256)'
])

export function getMigrationMinSharesOut(expectedShares: bigint): bigint {
  return (expectedShares * MIGRATION_MIN_SHARES_OUT_BPS) / 10_000n || 1n
}

async function quoteMigrationShares(
  client: PublicClient,
  vaultFrom: Address,
  vaultTo: Address,
  shares: bigint,
  isSourceV2: boolean
): Promise<bigint> {
  const assets = isSourceV2
    ? await Promise.all([
        client.readContract({ address: vaultFrom, abi: V2_VAULT_PRICE_ABI, functionName: 'pricePerShare' }),
        client.readContract({ address: vaultFrom, abi: V2_VAULT_PRICE_ABI, functionName: 'decimals' })
      ]).then(([pricePerShare, decimals]) => (shares * pricePerShare) / 10n ** decimals)
    : await client.readContract({ address: vaultFrom, abi: erc4626Abi, functionName: 'previewRedeem', args: [shares] })
  return client.readContract({ address: vaultTo, abi: erc4626Abi, functionName: 'previewDeposit', args: [assets] })
}

type VaultMigratorArgs = readonly [Address, Address, bigint]
type Erc4626RouterMigrateArgs = readonly [Address, Address, bigint, bigint]
type YearnVeCrvZapArgs = readonly [Address, Address, bigint, bigint, Address]
type MigrateArgs = VaultMigratorArgs | Erc4626RouterMigrateArgs | YearnVeCrvZapArgs

export function getVaultMigratorArgs(vaultFrom: Address, vaultTo: Address, shares: bigint): VaultMigratorArgs {
  return [vaultFrom, vaultTo, shares]
}

export function getErc4626RouterMigrateArgs(
  vaultFrom: Address,
  vaultTo: Address,
  shares: bigint,
  minSharesOut = DEFAULT_MIGRATION_MIN_SHARES_OUT
): Erc4626RouterMigrateArgs {
  return [vaultFrom, vaultTo, shares, minSharesOut]
}

export function getYearnVeCrvZapArgs(
  vaultFrom: Address,
  vaultTo: Address,
  shares: bigint,
  recipient: Address,
  minSharesOut = DEFAULT_MIGRATION_MIN_SHARES_OUT
): YearnVeCrvZapArgs {
  return [vaultFrom, vaultTo, shares, minSharesOut, recipient]
}

export function getMigrateArgs(
  migratorConfig: Pick<MigratorConfig, 'argumentType'>,
  vaultFrom: Address,
  vaultTo: Address,
  shares: bigint,
  recipient: Address,
  minSharesOut?: bigint
): MigrateArgs {
  switch (migratorConfig.argumentType) {
    case 'erc4626-router':
      return getErc4626RouterMigrateArgs(vaultFrom, vaultTo, shares, minSharesOut)
    case 'yearn-vecrv-zap':
      return getYearnVeCrvZapArgs(vaultFrom, vaultTo, shares, recipient, minSharesOut)
    default:
      return getVaultMigratorArgs(vaultFrom, vaultTo, shares)
  }
}

interface UseMigrateFlowProps {
  vaultFrom: Address
  vaultTo: Address
  router: Address
  vaultVersion?: string
  balance: bigint
  account?: Address
  chainId: number
  enabled: boolean
  allowPermit?: boolean
  permitSignature?: TPermitSignature // Provided after user signs permit
}

export const useMigrateFlow = ({
  vaultFrom,
  vaultTo,
  router,
  vaultVersion,
  balance,
  account,
  chainId,
  enabled,
  permitSignature,
  allowPermit = true
}: UseMigrateFlowProps): UseMigrateFlowReturn => {
  const client = usePublicClient({ chainId })
  const [permitType, setPermitType] = useState<PermitType>('none')
  const [isCheckingPermit, setIsCheckingPermit] = useState(true)

  // Get migrator config from registry or fallback to ERC_4626_ROUTER
  const migratorConfig = useMemo((): MigratorConfig => {
    const config = getMigratorConfig(router)

    // Fallback to ERC_4626_ROUTER for unknown contracts (v3 migration)
    if (!config) {
      const isSourceV3 = vaultVersion?.startsWith('3') || vaultVersion?.startsWith('~3')
      return {
        abi: ERC_4626_ROUTER_ABI,
        functionName: isSourceV3 ? 'migrate' : 'migrateFromV2',
        argumentType: 'erc4626-router',
        routerAddress: YEARN_4626_ROUTER
      }
    }

    return config
  }, [router, vaultVersion])

  // Use fallback router address if config specifies one, otherwise use the provided router
  const effectiveRouter = (migratorConfig.routerAddress ?? router) as Address

  // Check what type of permit the vault token supports
  useEffect(() => {
    const checkPermitSupport = async () => {
      if (!enabled || !client) {
        setIsCheckingPermit(false)
        return
      }

      setIsCheckingPermit(true)
      const type = await detectPermitType(client, vaultFrom)
      setPermitType(type)
      setIsCheckingPermit(false)
    }

    checkPermitSupport()
  }, [client, vaultFrom, enabled])

  // Check current allowance to the router
  const { allowance = 0n } = useTokenAllowance({
    account,
    token: vaultFrom,
    spender: effectiveRouter,
    watch: true,
    chainId,
    enabled
  })

  const isAllowanceSufficient = allowance >= balance
  const hasBalance = balance > 0n

  // Check if this is a V2 vault (V2 vaults have non-standard permit that doesn't work with router's selfPermit)
  const isV2Vault = !vaultVersion?.startsWith('3') && !vaultVersion?.startsWith('~3')

  // The ERC-4626 router and the veCRV zap enforce a minimum out on-chain; never sign it as 0.
  const usesMinSharesOut = migratorConfig.argumentType !== 'vault-migrator'
  const { data: minSharesOut, isError: isQuoteError } = useQuery({
    queryKey: [
      'migration-min-shares-out',
      chainId,
      migratorConfig.argumentType,
      effectiveRouter,
      vaultFrom,
      vaultTo,
      balance.toString(),
      isV2Vault
    ],
    queryFn: async () =>
      getMigrationMinSharesOut(
        migratorConfig.argumentType === 'yearn-vecrv-zap'
          ? await (client as PublicClient).readContract({
              address: effectiveRouter,
              abi: ZAP_VE_CRV_ABI,
              functionName: 'calc_expected_out',
              args: [vaultFrom, vaultTo, balance]
            })
          : await quoteMigrationShares(client as PublicClient, vaultFrom, vaultTo, balance, isV2Vault)
      ),
    enabled: enabled && !!client && usesMinSharesOut && balance > 0n,
    refetchInterval: 30_000
  })
  const hasMinSharesOut = !usesMinSharesOut || (minSharesOut !== undefined && !isQuoteError)

  // Only use permit flow for V3 vaults with EIP-2612 style permits
  // V2 vaults have a different permit signature (Bytes[65] instead of v,r,s) that's incompatible with selfPermit
  const supportsPermit =
    allowPermit && migratorConfig.argumentType === 'erc4626-router' && permitType === 'eip2612' && !isV2Vault

  // Determine route type: permit (if V3 with EIP-2612) or approve (V2 or no permit)
  const routeType: MigrateRouteType = supportsPermit ? 'permit' : 'approve'

  // Permit deadline - 20 minutes from now
  const permitDeadline = useMemo(() => {
    return BigInt(Math.floor(Date.now() / 1000) + 60 * DEFAULT_PERMIT_DEADLINE_MINUTES)
  }, [])

  // Prepare approve (when using approve flow and allowance insufficient)
  const prepareApproveEnabled = routeType === 'approve' && !isAllowanceSufficient && hasBalance && !!account && enabled
  const prepareApprove: AppUseSimulateContractReturnType = useSimulateContract({
    abi: erc20Abi,
    functionName: 'approve',
    address: vaultFrom,
    args: balance > 0n ? [effectiveRouter, balance] : undefined,
    chainId,
    query: { enabled: prepareApproveEnabled }
  })

  const prepareMigrateEnabled =
    routeType === 'approve' && hasBalance && !!account && enabled && isAllowanceSufficient && hasMinSharesOut
  const prepareMigrate: AppUseSimulateContractReturnType = useSimulateContract({
    abi: migratorConfig.abi,
    functionName: migratorConfig.functionName,
    address: effectiveRouter,
    args:
      balance > 0n && account && hasMinSharesOut
        ? getMigrateArgs(migratorConfig, vaultFrom, vaultTo, balance, account, minSharesOut)
        : undefined,
    account,
    chainId,
    query: { enabled: prepareMigrateEnabled }
  })

  // Prepare multicall transaction (for permit flow: selfPermit + migrate)
  const hasValidPermitSignature = !!permitSignature && permitSignature.deadline > BigInt(Math.floor(Date.now() / 1000))
  const prepareMulticallEnabled =
    routeType === 'permit' && hasBalance && !!account && enabled && hasValidPermitSignature && hasMinSharesOut

  // Encode multicall data: selfPermit + migrate
  const multicallData = useMemo(() => {
    if (!prepareMulticallEnabled || !permitSignature || balance <= 0n) {
      return undefined
    }

    // Encode selfPermit call
    const selfPermitData = encodeFunctionData({
      abi: ERC_4626_ROUTER_ABI,
      functionName: 'selfPermit',
      args: [vaultFrom, balance, permitSignature.deadline, permitSignature.v, permitSignature.r, permitSignature.s]
    })

    const migrateData = encodeFunctionData({
      abi: migratorConfig.abi,
      functionName: migratorConfig.functionName,
      args: getErc4626RouterMigrateArgs(vaultFrom, vaultTo, balance, minSharesOut)
    })

    return [selfPermitData, migrateData]
  }, [
    prepareMulticallEnabled,
    permitSignature,
    balance,
    vaultFrom,
    vaultTo,
    minSharesOut,
    migratorConfig.abi,
    migratorConfig.functionName
  ])

  const prepareMulticall: AppUseSimulateContractReturnType = useSimulateContract({
    abi: ERC_4626_ROUTER_ABI,
    functionName: 'multicall',
    address: effectiveRouter,
    args: multicallData ? [multicallData] : undefined,
    account,
    chainId,
    query: { enabled: prepareMulticallEnabled && !!multicallData }
  })

  // Determine error state
  const error = useMemo(() => {
    if (isQuoteError) return 'Migration quote failed'
    if (isCheckingPermit) return undefined
    if (routeType === 'approve' && prepareMigrate.isError) return 'Migration simulation failed'
    if (routeType === 'permit' && prepareMulticall.isError) return 'Migration simulation failed'
    return undefined
  }, [isQuoteError, isCheckingPermit, routeType, prepareMigrate.isError, prepareMulticall.isError])

  return {
    actions: {
      prepareApprove,
      prepareMigrate,
      prepareMulticall
    },
    periphery: {
      isAllowanceSufficient,
      isCheckingPermit,
      allowance,
      balance,
      prepareApproveEnabled,
      prepareMigrateEnabled,
      prepareMulticallEnabled,
      routeType,
      supportsPermit,
      permitDeadline,
      routerAddress: effectiveRouter,
      error
    }
  }
}
