import { isYvBtcAddress, YVBTC_CHAIN_ID } from '@pages/vaults/utils/yvBtc'
import { isYvUsdAddress, YVUSD_CHAIN_ID } from '@pages/vaults/utils/yvUsd'
import type { TKongVaultSnapshot } from '@shared/utils/schemas/kongVaultSnapshotSchema'

export const UNENDORSED_VAULT_WARNING_MESSAGE =
  'This vault is not endorsed by Yearn. Please be careful when interacting with it.'

const YEARN_V2_GOVERNANCE: Record<number, string[]> = {
  1: [
    '0xFEB4acf3df3cDEA7399794D0869ef76A6EfAff52',
    // Curve vault factory, owned by the governance address above
    '0x21b1FC8A52f179757bf555346130bF27c0C2A17A'
  ],
  10: ['0xF5d9D6133b698cE29567a90Ab35CfB874204B3A7'],
  250: ['0xC0E2830724C946a6748dDFE09753613cd38f6767'],
  8453: ['0xbfAABa9F56A39B814281D68d2Ad949e88D06b02E'],
  42161: ['0xb6bc033D34733329971B938fEf32faD7e98E56aD']
}

const OLD_V2_REGISTRIES: Record<number, string[]> = {
  1: ['0xe15461b18ee31b7379019dc523231c57d1cbc18c', '0x50c1a2eA0a861A967D9d0FFE2AE4012c2E053804'],
  10: ['0x1ba4eB0F44AB82541E56669e18972b0d6037dfE0'],
  250: ['0x727fe1759430df13655ddb0731dE0D0FDE929b04'],
  42161: ['0x3199437193625DCcD6F9C9e98BDf93582200Eb1f']
}

// An old registry does not count as an endorsement for vaults created from this date on.
const OLD_V2_REGISTRY_CUTOFF = Date.UTC(2023, 0, 1) / 1000

const includesAddress = (addresses: string[] | undefined, address: string): boolean =>
  Boolean(addresses?.some((candidate) => candidate.toLowerCase() === address.toLowerCase()))

const isLegacyV2 = (apiVersion?: string | null): boolean =>
  !(Number.parseInt((apiVersion ?? '').replace('~', ''), 10) >= 3)

const hasV2Endorsement = (chainId: number, snapshot: TKongVaultSnapshot): boolean => {
  const { governance, registry, inceptTime } = snapshot
  if (!governance || !registry || !inceptTime) {
    return false
  }
  return (
    includesAddress(YEARN_V2_GOVERNANCE[chainId], governance) &&
    (!includesAddress(OLD_V2_REGISTRIES[chainId], registry) || inceptTime < OLD_V2_REGISTRY_CUTOFF)
  )
}

/**
 * Whether a vault page must warn that Yearn does not endorse the vault. Endorsement has to be shown by the Kong
 * snapshot, so a missing snapshot or field counts as not endorsed. chainId and address come from the route.
 */
export function isUnendorsedVault({
  chainId,
  address,
  snapshot
}: {
  chainId: number
  address?: string
  snapshot?: TKongVaultSnapshot
}): boolean {
  const isExempt =
    (chainId === YVBTC_CHAIN_ID && isYvBtcAddress(address)) || (chainId === YVUSD_CHAIN_ID && isYvUsdAddress(address))
  if (isExempt) {
    return false
  }

  const meta = snapshot?.meta
  if (snapshot?.origin !== 'yearn' || meta?.inclusion?.isYearn !== true) {
    return true
  }
  if (!meta.type || !meta.kind || !meta.category) {
    return true
  }
  return isLegacyV2(snapshot.apiVersion) && !hasV2Endorsement(chainId, snapshot)
}
