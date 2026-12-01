import { type TVaultIdentity, vaultIdentitySnapshotSchema } from '@yearn/wrapped-contract'

export const YEARN_ASSETS = 'https://cdn.jsdelivr.net/gh/yearn/tokenassets@main'
// Mainnet contracts also used by the yBOLD app and vault-widget preset.
const YBOLD = '0x9f4330700a36b29952869fac9b33f45eedd8a3d8'
const STAKED_YBOLD = '0x23346b04a7f55b8760e5860aa5a77383d63491cd'
const BOLD = '0x6440f144b7e50d6a8439336510312d2f54beb01d'

export const smallVaultLogo = (logo: string | null): string | null =>
  logo?.startsWith('/')
    ? `/_next/image?url=${encodeURIComponent(logo)}&w=32&q=75`
    : (logo?.replace('/logo-128.png', '/logo-32.png') ?? null)

export function isRelationshipVaultVisible(vault: { chainId: number; address: string }): boolean {
  return vault.chainId !== 1 || vault.address.toLowerCase() !== YBOLD
}

export function vaultIdentity(
  vault: { chainId: number; address: string; label: string },
  snapshot: unknown,
  assetsBase = YEARN_ASSETS
): TVaultIdentity {
  const parsed = vaultIdentitySnapshotSchema.safeParse(snapshot)
  const data =
    parsed.success &&
    parsed.data.chainId === vault.chainId &&
    parsed.data.address.toLowerCase() === vault.address.toLowerCase()
      ? parsed.data
      : null
  // Match the main vault list's getVaultName cleanup and primary asset-logo selection.
  const rawName = data?.name || data?.meta?.name || data?.meta?.displayName || vault.label
  const name = rawName
    .replace(/^(curve|aerodrome|velodrome)\s+/i, '')
    .replace(' Factory yVault', ' LP')
    .replace(' yVault', '')
    .slice(0, 200)
  const token = data?.meta?.token ?? data?.asset
  const isStakedYBold = vault.chainId === 1 && vault.address.toLowerCase() === STAKED_YBOLD
  const isYvUsd =
    vault.chainId === 1 &&
    ['0x696d02db93291651ed510704c9b286841d506987', '0xaaafea48472f77563961cdb53291dedfb46f9040'].includes(
      vault.address.toLowerCase()
    )
  return {
    chainId: vault.chainId,
    address: vault.address.toLowerCase(),
    name: isStakedYBold ? 'yBOLD' : name,
    assetSymbol: isStakedYBold ? 'BOLD' : (token?.symbol ?? vault.label).slice(0, 100),
    logo: isStakedYBold
      ? `${assetsBase}/tokens/1/${BOLD}/logo-128.png`
      : isYvUsd
        ? '/yvusd-128.png'
        : token
          ? `${assetsBase}/tokens/${vault.chainId}/${token.address.toLowerCase()}/logo-128.png`
          : null,
    chainLogo: `${assetsBase}/chains/${vault.chainId}/logo-32.png`
  }
}
