import { loadLivePerformance } from '@wrapped/server/livePerformance'
import { fetchRecap, loadLiveBundle, RecapError } from '@wrapped/server/recap'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import {
  loadStoredStory,
  SnapshotBlobUnavailableError,
  storedStoryResponse,
  usesStoredRecaps
} from '@wrapped/server/storedRecap'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import { localHourClock, wrappedBundleRequestSchema } from '@yearn/wrapped-contract'
import { readWrappedRequestJson } from '@yearn/wrapped-contract/request-body'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }

async function readSnapshot<T>(request: Request, load: () => Promise<T>): Promise<T | undefined> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof SnapshotBlobUnavailableError && !request.signal.aborted) return undefined
    throw error
  }
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const address = params.get('address')
  const timeZone = params.get('timeZone')
  if (params.getAll('year').length > 1)
    return Response.json({ error: 'Provide one recap year.' }, { status: 400, headers })
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || params.getAll('address').length !== 1)
    return Response.json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  if ((params.get('year') ?? '2026') !== '2026')
    return Response.json({ error: 'Only the 2026 recap is supported.' }, { status: 400, headers })
  if (params.getAll('timeZone').length > 1 || (timeZone !== null && !localHourClock(timeZone)))
    return Response.json({ error: 'Provide one valid time zone.' }, { status: 400, headers })
  try {
    const stored = usesStoredRecaps()
    const highlights = params.get('highlights') === '1'
    const fullStory = params.get('story') === '1'
    const story = stored
      ? await readSnapshot(request, () => loadStoredStory(address, request, timeZone)).catch(() => {
          throw new RecapError('Snapshot data is temporarily unavailable. Please try again.', 503)
        })
      : undefined
    if (story === null) throw new RecapError('No Yearn history found for this address.', 404)
    if (story) {
      const { highlights: _, ...withoutHighlights } = story.payload
      const payload = highlights ? story.payload : withoutHighlights
      return fullStory
        ? storedStoryResponse(request, { ...story, payload }, headers)
        : Response.json(payload, { headers })
    }

    try {
      const payload = await fetchRecap(address, request.signal, timeZone ?? undefined, highlights)
      if (!stored || !fullStory) return Response.json(payload, { headers })
      const [{ vaults: identities }, performance] = await Promise.all([
        loadVaultIdentities(payload.vaults, request.signal),
        loadLivePerformance(payload, request.signal, { requireAvailable: true })
      ])
      if (payload.addresses) throw Error('The live recap returned a bundle for a single wallet')
      return storedStoryResponse(
        request,
        { payload: { ...payload, address: performance.address }, identities, performance },
        headers
      )
    } catch (error) {
      if (!stored || (error instanceof RecapError && error.status === 404)) throw error
      throw new RecapError('Yearn history is temporarily unavailable. Please try again.', 503)
    }
  } catch (error) {
    const status = error instanceof RecapError ? error.status : 502
    return Response.json(
      { error: error instanceof RecapError ? error.message : 'The recap could not be loaded. Please try again.' },
      {
        status,
        headers: { ...headers, ...([429, 503].includes(status) ? { 'Retry-After': '5' } : {}) }
      }
    )
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readWrappedRequestJson(request)
  if (body.tooLarge) return Response.json({ error: 'Request body too large.' }, { status: 413, headers })
  const parsed = wrappedBundleRequestSchema.safeParse(body.value)
  if (!parsed.success || (parsed.data.timeZone !== undefined && !localHourClock(parsed.data.timeZone)))
    return Response.json({ error: 'Provide valid bundle wallet addresses and time zone.' }, { status: 400, headers })

  try {
    const stored = usesStoredRecaps()
    const { addresses, timeZone } = parsed.data
    const snapshot = stored
      ? await readSnapshot(request, () => loadStoredBundle(addresses, request, timeZone))
      : undefined
    const story = snapshot === undefined ? await loadLiveBundle(addresses, request, timeZone) : snapshot
    if (!story) return Response.json({ error: 'No Yearn history found for this bundle.' }, { status: 404, headers })
    return stored ? storedStoryResponse(request, story, headers) : Response.json(story, { headers })
  } catch {
    return Response.json(
      { error: 'Bundle history is temporarily unavailable. Please try again.' },
      { status: 503, headers }
    )
  }
}
