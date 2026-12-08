import { fetchRecap } from '@wrapped/server/recap'
import { loadStoredStory, usesStoredRecaps } from '@wrapped/server/storedRecap'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const address = params.get('address')
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || params.getAll('address').length !== 1)
    return Response.json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  try {
    if (usesStoredRecaps()) {
      const story = await loadStoredStory(address, request)
      return story
        ? Response.json({ vaults: story.identities }, { headers })
        : Response.json({ error: 'No indexed Yearn history found for this address.' }, { status: 404, headers })
    }
    const recap = await fetchRecap(address, request.signal)
    return Response.json(await loadVaultIdentities(recap.vaults, request.signal), { headers })
  } catch {
    return Response.json({ error: 'Vault identities could not be loaded.' }, { status: 503, headers })
  }
}
