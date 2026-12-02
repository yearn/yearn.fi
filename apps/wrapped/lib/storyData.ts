import type { TSignedShares } from '@wrapped/lib/share'
import {
  parseWrapped,
  type TLivePerformance,
  type TVaultIdentity,
  vaultIdentitiesSchema,
  wrappedBundleRequestSchema,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

export type TStoryImages = Record<string, boolean>
export type TStoryVaultData = {
  signedShares?: TSignedShares
  performance?: TLivePerformance
  identities: TVaultIdentity[]
  images: TStoryImages
}

export class NoHistory extends Error {
  constructor(public signedShares?: TSignedShares) {
    super('No Yearn moves in 2026.')
  }
}
export async function loadStoryData(
  address: string,
  signal: AbortSignal,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
) {
  const params = new URLSearchParams({ address, year: '2026', highlights: '1', story: '1', timeZone })
  const response = await fetch('/api/recap?' + params, { signal, cache: 'no-store' })
  if (response.status === 404) throw new NoHistory((await response.json().catch(() => null))?.signedShares)
  if (!response.ok) throw new Error('Your recap could not be loaded. Please retry.')
  const body = await response.json()
  const payload = parseWrapped(body.payload)
  if (payload.address.toLowerCase() !== address.toLowerCase() || payload.addresses)
    throw new Error('The wallet data did not match the request. Please retry.')
  const { vaults: identities } = vaultIdentitiesSchema.parse({ vaults: body.identities })
  return { payload, vaultData: { identities, images: {}, signedShares: body.signedShares } as TStoryVaultData }
}

export async function loadBundleStoryData(addresses: string[], signal: AbortSignal, timeZone: string) {
  const input = wrappedBundleRequestSchema.parse({ addresses, timeZone })
  const response = await fetch('/api/recap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store',
    signal
  })
  const body: unknown = await response.json().catch(() => null)
  if (response.status === 404) throw new NoHistory()
  if (!response.ok) throw new Error('Your bundle could not be loaded. Please retry.')
  const parsed = wrappedBundleStorySchema.safeParse(body)
  if (!parsed.success) throw new Error('Your bundle could not be verified. Please retry.')
  const { payload, performance, identities } = parsed.data
  if (payload.addresses?.join() !== input.addresses.join() || performance.address !== payload.address) {
    throw new Error('The recap did not match the requested bundle. Please retry.')
  }
  if (performance.end !== payload.period.end) throw new Error('The wallet data covers different dates. Please retry.')
  return { payload, vaultData: { performance, identities, images: {} } }
}
