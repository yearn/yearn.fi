import { vaultIdentity, YEARN_ASSETS } from '@wrapped/lib/vaultIdentity'
import { type TVaultIdentity, type TWrapped, vaultIdentitiesSchema } from '@yearn/wrapped-contract'

const identityConcurrency = 8

export async function loadVaultIdentities(vaultPositions: TWrapped['vaults'], signal: AbortSignal) {
  const kong = (process.env.NEXT_PUBLIC_KONG_REST_URL ?? 'https://kong.yearn.fi/api/rest').replace(/\/$/, '')
  const assets = (process.env.NEXT_PUBLIC_BASE_YEARN_ASSETS_URI ?? YEARN_ASSETS).replace(/\/$/, '')
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  const batches = Array.from({ length: Math.ceil(vaultPositions.length / identityConcurrency) }, (_, index) =>
    vaultPositions.slice(index * identityConcurrency, (index + 1) * identityConcurrency)
  )
  const vaults = await batches.reduce(async (pending, batch) => {
    const loaded = await pending
    const identities = await Promise.all(
      batch.map(async (vault) => {
        if (deadline.aborted) return vaultIdentity(vault, null, assets)
        const snapshot = await fetch(`${kong}/snapshot/${vault.chainId}/${vault.address}`, {
          next: { revalidate: 3600 },
          signal: deadline
        })
          .then(async (response) => (response.ok ? response.json() : null))
          .catch(() => null)
        return vaultIdentity(vault, snapshot, assets)
      })
    )
    return loaded.concat(identities)
  }, Promise.resolve<TVaultIdentity[]>([]))
  return vaultIdentitiesSchema.parse({ vaults })
}
