import { z } from 'zod'
import { acquireBundleGrowthSlot } from '@/server/holdings/bundleGrowthConcurrency'
import { json, noContent, POST_CORS_HEADERS, readBoundedBodyText, WALLET_SCOPED_CACHE_CONTROL } from '@/server/http'
import { MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

const MAX_BODY_BYTES = 4 * 1024

const requestSchema = z.object({
  addresses: z
    .array(z.string().regex(/^0x(?!0{40}$)[0-9a-fA-F]{40}$/))
    .min(1)
    .max(MAX_BUNDLE_WALLETS),
  timeframe: z.enum(['1y', 'all']).default('1y'),
  vault: z
    .object({
      chainId: z.number().int().positive(),
      vaultAddress: z.string().regex(/^0x(?!0{40}$)[0-9a-fA-F]{40}$/),
      valueMode: z.enum(['underlying', 'usd']).default('underlying')
    })
    .optional()
})

const headers = { ...POST_CORS_HEADERS, 'Cache-Control': WALLET_SCOPED_CACHE_CONTROL }

export const OPTIONS = () => noContent(POST_CORS_HEADERS)

export async function POST(request: Request): Promise<Response> {
  const text = request.body ? await readBoundedBodyText(request.body, MAX_BODY_BYTES).catch(() => undefined) : ''
  if (text === null) return json({ error: 'Request body too large.' }, { status: 413, headers })

  const payload: unknown = await new Response(text).json().catch(() => undefined)
  const parsed = requestSchema.safeParse(payload)
  if (!parsed.success)
    return json(
      { error: `Provide 1 to ${MAX_BUNDLE_WALLETS} wallet addresses and a valid history timeframe.` },
      { status: 400, headers }
    )
  if (!process.env.ENVIO_GRAPHQL_URL)
    return json({ error: 'Holdings data is not configured.' }, { status: 503, headers })
  const addresses = [...new Set(parsed.data.addresses.map((address) => address.toLowerCase()))].sort()
  const releaseSlot = await acquireBundleGrowthSlot()
  if (!releaseSlot) {
    return json(
      { error: 'Bundle growth is busy. Try again shortly.' },
      { status: 429, headers: { ...headers, 'Retry-After': '5' } }
    )
  }

  try {
    const { getHoldingsBundleGrowth } = await import('@/server/lib/holdings/services/pnlSimple')
    const { timeframe, vault } = parsed.data
    return json({ addresses, ...(await getHoldingsBundleGrowth(addresses, timeframe, vault)) }, { headers })
  } catch {
    return json({ error: 'Unable to load bundle growth right now.' }, { status: 502, headers })
  } finally {
    await releaseSlot()
  }
}
