import { isRelationshipVaultVisible, smallVaultLogo } from '@wrapped/lib/vaultIdentity'
import {
  MAX_WRAPPED_BUNDLE_WALLETS,
  parseLivePerformance,
  parseWrapped,
  type TBundleRecapFacts,
  type TLivePerformance,
  type TSnapshotStory,
  type TVaultIdentity,
  type TWrapped,
  vaultIdentitiesSchema,
  wrappedBundleRequestSchema,
  wrappedBundleSizeMessage,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

export class NoRecapHistory extends Error {}

export function checkRecapHistory(payload: TWrapped) {
  if (
    !payload.vaults.length &&
    !payload.highlights?.governance &&
    !payload.activity.monthly.some(({ count }) => count > 0)
  ) {
    throw new NoRecapHistory()
  }
}

export type TStoryImages = Record<string, boolean>
export type TStoryVaultData = {
  performance: TLivePerformance
  identities: TVaultIdentity[]
  images: TStoryImages
  snapshotStory?: TSnapshotStory
  bundleFacts?: TBundleRecapFacts
}

function preloadImage(url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const cleanup = () => {
      clearTimeout(timeout)
      image.onload = null
      image.onerror = null
      signal.removeEventListener('abort', abort)
    }
    const finish = (loaded: boolean) => {
      cleanup()
      if (!loaded) image.src = ''
      resolve(loaded)
    }
    const abort = () => {
      cleanup()
      image.src = ''
      reject(signal.reason ?? new DOMException('Loading cancelled', 'AbortError'))
    }
    const timeout = setTimeout(() => finish(false), 15000)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) {
      abort()
      return
    }
    image.decoding = 'async'
    image.fetchPriority = url.includes('128.png') ? 'low' : 'auto'
    image.onload = () =>
      void image.decode().then(
        () => finish(true),
        () => finish(false)
      )
    image.onerror = () => finish(false)
    image.src = url
  })
}

export async function preloadVaultImages(vaults: TVaultIdentity[], signal: AbortSignal): Promise<TStoryImages> {
  const urls = [
    ...new Set(vaults.filter(isRelationshipVaultVisible).flatMap((v) => [smallVaultLogo(v.logo), v.logo, v.chainLogo]))
  ].filter((url): url is string => Boolean(url))
  const images = await Promise.all(urls.map(async (url) => [url, await preloadImage(url, signal)] as const))
  return Object.fromEntries(images)
}

function recapJson(response: Response): Promise<unknown> {
  if (
    typeof DecompressionStream === 'function' &&
    response.headers.get('Content-Type') === 'application/gzip' &&
    response.body
  ) {
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
  }
  return response.json()
}

export async function loadStoryData(
  address: string,
  signal: AbortSignal,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  storedRecaps = false
): Promise<{
  payload: TWrapped
  vaultData: TStoryVaultData
}> {
  const controller = new AbortController()
  const requestSignal = AbortSignal.any([signal, controller.signal])
  const read = async <T>(path: string, parse: (input: unknown) => T, error: string, preferGzip = false): Promise<T> => {
    const gzip = preferGzip && typeof DecompressionStream === 'function'
    const response = await fetch(`${path}${path.includes('?') ? '&' : '?'}address=${encodeURIComponent(address)}`, {
      signal: requestSignal,
      cache: 'no-store',
      headers: gzip ? { Accept: 'application/gzip' } : undefined
    })
    if (response.status === 404 && path.startsWith('/api/recap?')) throw new NoRecapHistory()
    if (!response.ok) throw new Error(error)
    return parse(await recapJson(response))
  }
  const recapPath = `/api/recap?year=2026&highlights=1&timeZone=${encodeURIComponent(timeZone)}`
  if (storedRecaps) {
    const { payload, identities, performance, snapshotStory } = await read(
      recapPath + '&story=1',
      wrappedBundleStorySchema.parse,
      'Your recap could not be loaded. Please retry.',
      true
    )
    const wallet = address.toLowerCase()
    if (payload.address !== wallet || payload.addresses || performance.address !== wallet) {
      throw new Error('The wallet data did not match the request. Please retry.')
    }
    if (performance.end !== payload.period.end) throw new Error('The wallet data covers different dates. Please retry.')
    checkRecapHistory(payload)
    return {
      payload,
      vaultData: { performance, identities, snapshotStory, images: await preloadVaultImages(identities, requestSignal) }
    }
  }
  try {
    const recap = read(recapPath, parseWrapped, 'Your recap could not be loaded. Please retry.')
    const returns = read('/api/performance', parseLivePerformance, 'Vault returns could not be loaded. Please retry.')
    const assets = read(
      '/api/vault-identities',
      (input) => vaultIdentitiesSchema.parse(input).vaults,
      'Vault details could not be loaded. Please retry.'
    ).then(async (identities) => ({ identities, images: await preloadVaultImages(identities, requestSignal) }))
    const auxiliary = Promise.all([returns, assets] as const)
    void auxiliary.catch(() => undefined)
    const payload = await recap
    if (payload.address.toLowerCase() !== address.toLowerCase())
      throw new Error('The wallet data did not match the request. Please retry.')
    checkRecapHistory(payload)
    if (!payload.vaults.length && !payload.firstActivity && payload.highlights?.governance) {
      controller.abort()
      return {
        payload,
        vaultData: {
          identities: [],
          images: {},
          performance: {
            address: payload.address,
            generatedAt: payload.generatedAt,
            end: payload.period.end,
            issues: [],
            snapshots: [],
            balance: [],
            families: []
          }
        }
      }
    }
    const performance = await returns
    if (performance.address.toLowerCase() !== address.toLowerCase())
      throw new Error('The wallet data did not match the request. Please retry.')
    if (performance.end !== payload.period.end) throw new Error('The wallet data covers different dates. Please retry.')
    return { payload, vaultData: { performance, ...(await auxiliary)[1] } }
  } catch (error) {
    controller.abort()
    throw error
  }
}

export async function loadBundleStoryData(addresses: string[], signal: AbortSignal, timeZone: string) {
  if (addresses.length > MAX_WRAPPED_BUNDLE_WALLETS) throw new Error(wrappedBundleSizeMessage)
  const input = wrappedBundleRequestSchema.parse({ addresses, timeZone })
  const response = await fetch('/api/recap', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(typeof DecompressionStream === 'function' ? { Accept: 'application/gzip' } : {})
    },
    body: JSON.stringify(input),
    cache: 'no-store',
    signal
  })
  const body = await recapJson(response).catch(() => null)
  if (response.status === 404) throw new NoRecapHistory()
  if (!response.ok) throw new Error('Your bundle could not be loaded. Please retry.')
  const parsed = wrappedBundleStorySchema.safeParse(body)
  if (!parsed.success) throw new Error('Your bundle could not be verified. Please retry.')
  const { payload, performance, identities, bundleFacts } = parsed.data
  if (payload.addresses?.join() !== input.addresses.join() || performance.address !== payload.address) {
    throw new Error('The recap did not match the requested bundle. Please retry.')
  }
  checkRecapHistory(payload)
  if (performance.end !== payload.period.end) throw new Error('The wallet data covers different dates. Please retry.')
  return {
    payload,
    vaultData: { performance, identities, bundleFacts, images: await preloadVaultImages(identities, signal) }
  }
}
