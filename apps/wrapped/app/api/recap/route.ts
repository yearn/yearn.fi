import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import { fetchRecap, RecapError } from '@wrapped/server/recap'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import { loadStoredStory, storedStoryResponse, usesStoredRecaps } from '@wrapped/server/storedRecap'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import {
  localHourClock,
  wrappedBundleRequestSchema,
  wrappedBundleSourceSchema,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }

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
    if (usesStoredRecaps()) {
      const story = await loadStoredStory(address, request, timeZone).catch(() => {
        throw new RecapError('Snapshot data is temporarily unavailable. Please try again.', 503)
      })
      if (!story) throw new RecapError('No indexed Yearn history found for this address.', 404)
      const { highlights: _, ...withoutHighlights } = story.payload
      const payload = params.get('highlights') === '1' ? story.payload : withoutHighlights
      return params.get('story') === '1'
        ? storedStoryResponse(request, { ...story, payload }, headers)
        : Response.json(payload, { headers })
    }
    return Response.json(
      await fetchRecap(address, request.signal, timeZone ?? undefined, params.get('highlights') === '1'),
      {
        headers
      }
    )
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
  const parsed = wrappedBundleRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success || (parsed.data.timeZone !== undefined && !localHourClock(parsed.data.timeZone)))
    return Response.json({ error: 'Provide valid bundle wallet addresses and time zone.' }, { status: 400, headers })

  try {
    if (usesStoredRecaps()) {
      const story = await loadStoredBundle(parsed.data.addresses, request, parsed.data.timeZone)
      if (!story)
        return Response.json({ error: 'No indexed Yearn history found for this bundle.' }, { status: 404, headers })
      return storedStoryResponse(request, story, headers)
    }
    const url = new URL('/api/holdings/wrapped', process.env.YEARN_HOLDINGS_URL ?? 'https://yearn.fi')
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
      cache: 'no-store',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(180000)])
    })
    if (response.status === 404) {
      return Response.json({ error: 'No indexed Yearn history found for this bundle.' }, { status: 404, headers })
    }
    if (!response.ok) throw new Error('Bundle source unavailable')
    const { payload, history } = wrappedBundleSourceSchema.parse(await response.json())
    if (payload.addresses?.join() !== parsed.data.addresses.join() || history.address !== payload.address) {
      throw new Error('Bundle source does not match the requested wallets')
    }
    const { vaults: identities } = await loadVaultIdentities(payload.vaults, request.signal)
    const families = summarizeFamilyPerformance(
      history,
      payload.period.end,
      payload.return.baselineDate,
      Boolean(payload.return.partial)
    )
    return Response.json(
      wrappedBundleStorySchema.parse({
        payload,
        identities,
        performance: {
          address: payload.address,
          generatedAt: payload.generatedAt,
          end: payload.period.end,
          balance: [],
          snapshots: [],
          families,
          issues: payload.coverage.issues
        }
      }),
      { headers }
    )
  } catch {
    return Response.json(
      { error: 'Bundle history is temporarily unavailable. Please try again.' },
      { status: 503, headers }
    )
  }
}
