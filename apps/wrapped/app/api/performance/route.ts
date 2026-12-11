import { loadLivePerformance } from '@wrapped/server/livePerformance'
import { fetchRecap, RecapError } from '@wrapped/server/recap'
import { loadStoredStory, SnapshotBlobUnavailableError, usesStoredRecaps } from '@wrapped/server/storedRecap'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const address = params.get('address')
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || params.getAll('address').length !== 1)
    return Response.json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  const snapshotConfigured = usesStoredRecaps()
  try {
    if (snapshotConfigured) {
      try {
        const story = await loadStoredStory(address, request)
        return story
          ? Response.json(story.performance, { headers })
          : Response.json({ error: 'No Yearn history found for this address.' }, { status: 404, headers })
      } catch (error) {
        if (!(error instanceof SnapshotBlobUnavailableError) || request.signal.aborted) throw error
      }
    }
    const recap = await fetchRecap(address, request.signal).catch((error) => {
      if (!snapshotConfigured || !(error instanceof RecapError) || error.status !== 404 || request.signal.aborted)
        throw error
      // A recap without highlights cannot distinguish a governance-only wallet from a wallet with no history.
      return fetchRecap(address, request.signal, undefined, true)
    })
    return Response.json(await loadLivePerformance(recap, request.signal, { requireAvailable: snapshotConfigured }), {
      headers
    })
  } catch (error) {
    if (snapshotConfigured && error instanceof RecapError && error.status === 404 && !request.signal.aborted)
      return Response.json({ error: error.message }, { status: 404, headers })
    return Response.json(
      { error: 'Live performance sources are temporarily unavailable. Please retry.' },
      { status: 503, headers }
    )
  }
}
