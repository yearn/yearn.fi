import {
  localHourClock,
  parseWrapped,
  wrappedBundleRequestSchema,
  wrappedBundleSourceSchema
} from '@yearn/wrapped-contract'
import { readWrappedRequestJson } from '@yearn/wrapped-contract/request-body'
import { GET_CORS_HEADERS, json, noContent, queryString, WALLET_SCOPED_CACHE_CONTROL } from '@/server/http'

const corsHeaders = {
  ...GET_CORS_HEADERS,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
}
const headers = { ...corsHeaders, 'Cache-Control': WALLET_SCOPED_CACHE_CONTROL }
export const OPTIONS = (): Response => noContent(corsHeaders)

export async function GET(request: Request): Promise<Response> {
  const address = queryString(request, 'address')
  const year = queryString(request, 'year') ?? '2026'
  const params = new URL(request.url).searchParams
  const timeZone = params.get('timeZone')
  const clock = timeZone === null ? undefined : localHourClock(timeZone)
  if (params.getAll('year').length > 1)
    return Response.json({ error: 'Provide one recap year.' }, { status: 400, headers })
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address))
    return json({ error: 'Enter a valid wallet address.' }, { status: 400, headers })
  if (year !== '2026') return json({ error: 'Only the 2026 recap is supported.' }, { status: 400, headers })
  if (params.getAll('timeZone').length > 1 || clock === null)
    return json({ error: 'Provide one valid time zone.' }, { status: 400, headers })
  if (!process.env.ENVIO_GRAPHQL_URL)
    return json({ error: 'Holdings data is not configured.' }, { status: 503, headers })
  try {
    const { getWrapped } = await import('@/server/lib/holdings/services/wrapped')
    const payload = parseWrapped(await getWrapped(address, clock, params.get('highlights') === '1'))
    if (!payload.firstActivity && payload.vaults.length === 0 && !payload.highlights?.governance)
      return json({ error: 'No indexed Yearn history found.' }, { status: 404, headers })
    return json(payload, { headers })
  } catch {
    return json({ error: 'Yearn history is temporarily unavailable. Please try again.' }, { status: 502, headers })
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readWrappedRequestJson(request)
  if (body.tooLarge) return json({ error: 'Request body too large.' }, { status: 413, headers })
  const parsed = wrappedBundleRequestSchema.safeParse(body.value)
  if (!parsed.success) return json({ error: 'Provide valid bundle wallet addresses.' }, { status: 400, headers })
  const { addresses, timeZone } = parsed.data
  const clock = timeZone === undefined ? undefined : localHourClock(timeZone)
  if (clock === null) return json({ error: 'Provide one valid time zone.' }, { status: 400, headers })
  if (!process.env.ENVIO_GRAPHQL_URL)
    return json({ error: 'Holdings data is not configured.' }, { status: 503, headers })
  try {
    const { getWrappedBundle } = await import('@/server/lib/holdings/services/wrapped')
    const result = await getWrappedBundle(addresses, clock)
    if (!result.payload.firstActivity && result.payload.vaults.length === 0 && !result.payload.highlights?.governance)
      return json({ error: 'No indexed Yearn history found.' }, { status: 404, headers })
    return json(wrappedBundleSourceSchema.parse(result), { headers })
  } catch {
    return json({ error: 'Yearn history is temporarily unavailable. Please try again.' }, { status: 502, headers })
  }
}
