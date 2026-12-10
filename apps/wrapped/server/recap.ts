import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import {
  parseWrapped,
  type TWrapped,
  wrappedBundleSourceSchema,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

export class RecapError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}

export async function fetchRecap(
  address: string,
  signal?: AbortSignal,
  timeZone?: string,
  includeHighlights = false
): Promise<TWrapped> {
  const base = process.env.YEARN_HOLDINGS_URL ?? 'https://yearn.fi'
  const url = new URL('/api/holdings/wrapped', base)
  url.searchParams.set('address', address.toLowerCase())
  url.searchParams.set('year', '2026')
  if (timeZone) url.searchParams.set('timeZone', timeZone)
  if (includeHighlights) url.searchParams.set('highlights', '1')
  const response = await fetch(url, {
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000)
  }).catch(() => {
    throw new RecapError('Yearn history is temporarily unavailable. Please try again.', 503)
  })
  if (!response.ok) {
    const status = [400, 404, 429, 503].includes(response.status) ? response.status : 502
    throw new RecapError(
      status === 404
        ? 'No Yearn history found for this address.'
        : 'Yearn history is temporarily unavailable. Please try again.',
      status
    )
  }
  const payload = parseWrapped(await response.json())
  if (payload.address.toLowerCase() !== address.toLowerCase())
    throw new RecapError('The recap address did not match the request.', 502)
  return payload
}

export async function loadLiveBundle(addresses: string[], request: Request, timeZone?: string) {
  const url = new URL('/api/holdings/wrapped', process.env.YEARN_HOLDINGS_URL ?? 'https://yearn.fi')
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ addresses, timeZone }),
    cache: 'no-store',
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(180000)])
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Bundle source unavailable')
  const { payload, history } = wrappedBundleSourceSchema.parse(await response.json())
  if (payload.addresses?.join() !== addresses.join() || history.address !== payload.address) {
    throw new Error('Bundle source does not match the requested wallets')
  }
  const { vaults: identities } = await loadVaultIdentities(payload.vaults, request.signal)
  const families = summarizeFamilyPerformance(
    history,
    payload.period.end,
    payload.return.baselineDate,
    Boolean(payload.return.partial)
  )
  return wrappedBundleStorySchema.parse({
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
  })
}
