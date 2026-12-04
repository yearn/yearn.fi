import type { Address } from 'viem'
import { getAddress, isAddress, parseAbi, zeroAddress } from 'viem'
import { useReadContracts } from 'wagmi'

const registryAbi = parseAbi([
  'function isEndorsed(address vault) view returns (bool)',
  'function isVaultEndorsed(address vault) view returns (bool)'
])

const v3Registry = '0xd40ecF29e001c76Dcc4cC0D9cd50520CE845B038'
const legacyV3Registry = '0xff31A1B020c868F6eA3f61Eb953344920EeCA3af'

// These are deployment addresses from Yearn's registry configuration. Kong's snapshot cannot select a registry.
const v3Registries: Partial<Record<number, readonly Address[]>> = {
  1: [v3Registry, legacyV3Registry],
  137: [v3Registry, legacyV3Registry],
  146: [v3Registry],
  8453: [v3Registry, legacyV3Registry],
  42161: [v3Registry, legacyV3Registry],
  747474: [v3Registry]
}

const v2Registries: Partial<Record<number, Address>> = {
  1: '0xaF1f5e1c19cB68B30aAD73846eFfDf78a5863319',
  10: '0x79286Dd38C9017E5423073bAc11F53357Fc5C128',
  8453: '0xF3885eDe00171997BFadAa98E01E167B53a78Ec5'
}

export function getVaultEndorsementCalls(chainId: number, address?: string) {
  if (!address || !isAddress(address, { strict: false }) || address.toLowerCase() === zeroAddress) return []

  const args = [getAddress(address)] as const
  const v2Registry = v2Registries[chainId]
  return [
    ...(v3Registries[chainId] ?? []).map((registry) => ({
      chainId,
      abi: registryAbi,
      address: registry,
      functionName: 'isEndorsed' as const,
      args
    })),
    ...(v2Registry
      ? [{ chainId, abi: registryAbi, address: v2Registry, functionName: 'isVaultEndorsed' as const, args }]
      : [])
  ]
}

export function useOnchainVaultEndorsement(chainId: number, address?: string): boolean {
  const contracts = getVaultEndorsementCalls(chainId, address)
  const { data } = useReadContracts({
    contracts,
    query: { enabled: contracts.length > 0, staleTime: 60_000, retry: false }
  })
  return data?.some((result) => result.status === 'success' && result.result === true) === true
}
