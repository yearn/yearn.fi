import { vaultIdentity, YEARN_ASSETS } from '@wrapped/lib/vaultIdentity'
import { fetchRecap } from '@wrapped/server/recap'
import { vaultIdentitiesSchema } from '@yearn/wrapped-contract'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const address = params.get('address')
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || params.getAll('address').length !== 1)
    return Response.json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  try {
    const recap = await fetchRecap(address, request.signal)
    const kong = (process.env.NEXT_PUBLIC_KONG_REST_URL ?? 'https://kong.yearn.fi/api/rest').replace(/\/$/, '')
    const assets = (process.env.NEXT_PUBLIC_BASE_YEARN_ASSETS_URI ?? YEARN_ASSETS).replace(/\/$/, '')
    const vaults = await Promise.all(
      recap.vaults.map(async (vault) => {
        const snapshot = await fetch(`${kong}/snapshot/${vault.chainId}/${vault.address}`, {
          next: { revalidate: 3600 },
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
        })
          .then(async (response) => (response.ok ? response.json() : null))
          .catch(() => null)
        return vaultIdentity(vault, snapshot, assets)
      })
    )
    return Response.json(vaultIdentitiesSchema.parse({ vaults }), { headers })
  } catch {
    return Response.json({ error: 'Vault identities could not be loaded.' }, { status: 503, headers })
  }
}
