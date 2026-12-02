import { buildDeck } from '@wrapped/lib/cards'
import { demo, demoLocalActivityHours } from '@wrapped/lib/demo'
import { emptyDeck } from '@wrapped/lib/emptyDeck'
import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import { fetchRecap, RecapError } from '@wrapped/server/recap'
import { signDeck } from '@wrapped/server/signedShares'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import {
  historyCacheHeader,
  localHourClock,
  wrappedBundleRequestSchema,
  wrappedBundleSourceSchema,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const privateHeaders = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' }

export async function GET(request: Request): Promise<Response> {
  const headers = { ...privateHeaders, [historyCacheHeader]: 'unknown' }
  const params = new URL(request.url).searchParams
  const address = params.get('address')
  const timeZone = params.get('timeZone')
  if (params.getAll('year').length > 1)
    return Response.json({ error: 'Provide one recap year.' }, { status: 400, headers })
  if ((params.get('year') ?? '2026') !== '2026')
    return Response.json({ error: 'Only the 2026 recap is supported.' }, { status: 400, headers })
  if (params.getAll('timeZone').length > 1 || (timeZone !== null && !localHourClock(timeZone)))
    return Response.json({ error: 'Provide one valid time zone.' }, { status: 400, headers })
  const story = params.get('story') === '1'
  if (story && params.get('demo') === '1' && !address) {
    const deck = buildDeck(demo, { isDemo: true, localHours: demoLocalActivityHours(timeZone ?? 'UTC') })
    return Response.json({ signedShares: signDeck('demo', deck) }, { headers })
  }
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || params.getAll('address').length !== 1)
    return Response.json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  try {
    const payload = await fetchRecap(
      address,
      request.signal,
      timeZone ?? undefined,
      story || params.get('highlights') === '1',
      (state) => {
        headers[historyCacheHeader] = state
      }
    )
    if (params.get('story') !== '1') return Response.json(payload, { headers })
    if (
      !payload.highlights?.governance &&
      !payload.vaults.length &&
      !payload.activity.monthly.some((month) => month.count > 0)
    ) {
      throw new RecapError('No Yearn moves in 2026.', 404)
    }
    const { vaults: identities } = await loadVaultIdentities(payload.vaults, request.signal)
    const deck = buildDeck(payload, { vaultData: { identities, images: {} } })
    return Response.json({ payload, identities, signedShares: signDeck(address, deck) }, { headers })
  } catch (error) {
    const status = error instanceof RecapError ? error.status : 502
    return Response.json(
      {
        error: error instanceof RecapError ? error.message : 'The recap could not be loaded. Please try again.',
        ...(status === 404 && story ? { signedShares: signDeck(address, emptyDeck) } : {})
      },
      {
        status,
        headers: { ...headers, ...([429, 503].includes(status) ? { 'Retry-After': '5' } : {}) }
      }
    )
  }
}

export async function POST(request: Request): Promise<Response> {
  const headers = privateHeaders
  const parsed = wrappedBundleRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success || (parsed.data.timeZone !== undefined && !localHourClock(parsed.data.timeZone)))
    return Response.json({ error: 'Provide valid bundle wallet addresses and time zone.' }, { status: 400, headers })

  try {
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
