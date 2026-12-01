import { vaultIdentity, YEARN_ASSETS } from '@wrapped/lib/vaultIdentity'
import { type TWrapped, vaultIdentitiesSchema } from '@yearn/wrapped-contract'

export async function loadVaultIdentities(vaultPositions: TWrapped['vaults'], signal: AbortSignal) {
  const kong = (process.env.NEXT_PUBLIC_KONG_REST_URL ?? 'https://kong.yearn.fi/api/rest').replace(/\/$/, '')
  const assets = (process.env.NEXT_PUBLIC_BASE_YEARN_ASSETS_URI ?? YEARN_ASSETS).replace(/\/$/, '')
  const vaults = await Promise.all(
    vaultPositions.map(async (vault) => {
      const snapshot = await fetch(`${kong}/snapshot/${vault.chainId}/${vault.address}`, {
        next: { revalidate: 3600 },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
      })
        .then(async (response) => (response.ok ? response.json() : null))
        .catch(() => null)
      return vaultIdentity(vault, snapshot, assets)
    })
  )
  return vaultIdentitiesSchema.parse({ vaults })
}
