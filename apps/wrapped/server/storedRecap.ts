import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buffer as streamBuffer } from 'node:stream/consumers'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { bundleReplayShardSchema, bundleReplayWalletSchema } from '@wrapped/server/bundleReplayInputs'
import {
  bestVaultByPps,
  buildLocalActivityHours,
  localHourClock,
  storedRecapSchema,
  type TLivePerformance,
  type TWrapped
} from '@yearn/wrapped-contract'

const decompress = promisify(gunzip)
const blobMetadata: { current?: { release: string; expiresAt: number; entries: Map<string, unknown> } } = {}

function metadataForRelease(url: URL, end: string) {
  const release = url.href + '#' + end
  const now = Date.now()
  const cached = blobMetadata.current
  if (cached?.release === release && cached.expiresAt > now) return cached.entries

  // Keep the manifest and its indexes together. A process stores only its current release.
  const entries = new Map<string, unknown>()
  blobMetadata.current = { release, expiresAt: now + 60_000, entries }
  return entries
}

export const usesStoredRecaps = () => Boolean(process.env.WRAPPED_SNAPSHOT_DIR || process.env.WRAPPED_SNAPSHOT_BLOB_URL)

function filterStoredBestVault(payload: TWrapped, performance: TLivePerformance): TWrapped {
  const { highlights } = payload
  const results = highlights?.vaultResults
  if (!highlights || !results?.pps.winner) return payload

  const keyOf = ({ chainId, address }: { chainId: number; address: string }) => `${chainId}:${address.toLowerCase()}`
  const complete = new Set(payload.vaults.filter(({ isComplete }) => isComplete).map(keyOf))
  const excluded = new Set(results.pps.excluded?.map(keyOf))
  const alternatives = performance.families.flatMap((vault) => {
    const { chainId, address, label, returnPct } = vault
    const key = keyOf(vault)
    const points = vault.points.slice(-367)
    return returnPct !== null && complete.has(key) && !excluded.has(key) && points.some(({ value }) => value !== null)
      ? [{ chainId, address, label: label.slice(0, 200), pct: returnPct, points }]
      : []
  })
  const winner = bestVaultByPps(alternatives, highlights.vaultBalances, results.pps.winner)
  return winner === results.pps.winner
    ? payload
    : { ...payload, highlights: { ...highlights, vaultResults: { ...results, pps: { ...results.pps, winner } } } }
}

async function readStoredStory(
  address: string,
  request: Request,
  sharedReads: Map<string, Promise<unknown>>,
  timeZone?: string | null,
  includeReplay = false
) {
  const wallet = address.toLowerCase()
  if (!/^0x[a-f0-9]{40}$/.test(wallet)) throw Error('Invalid wallet address')
  const root = process.env.WRAPPED_SNAPSHOT_DIR
  const remote = process.env.WRAPPED_SNAPSHOT_BLOB_URL
  const end = process.env.WRAPPED_SNAPSHOT_END
  if (Boolean(root) === Boolean(remote) || !end || !/^2026-\d{2}-\d{2}$/.test(end)) {
    throw Error('Configure exactly one snapshot source and its end date')
  }

  const url = remote ? new URL(remote.endsWith('/') ? remote : remote + '/') : null
  const token =
    process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.VERCEL === '1' ? request.headers.get('x-vercel-oidc-token') : null) ||
    process.env.VERCEL_OIDC_TOKEN
  if (
    url &&
    (url.protocol !== 'https:' ||
      !/^[a-z0-9-]+\.private\.blob\.vercel-storage\.com$/.test(url.hostname) ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !token)
  ) {
    throw Error('Configure an authenticated private Blob prefix')
  }

  const fetchBlob = (path: string, range?: string) =>
    fetch(new URL(path, url!), {
      cache: 'no-store',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, ...(range ? { Range: range, 'Accept-Encoding': 'identity' } : {}) },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)])
    })
  const loadJson = async (path: string): Promise<unknown> => {
    if (root) {
      try {
        const bytes = await readFile(join(root, path), { signal: request.signal })
        return JSON.parse((path.endsWith('.gz') ? await decompress(bytes) : bytes).toString('utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    }
    const response = await fetchBlob(path)
    if (response.status === 404) return null
    if (!response.ok) throw Error('Snapshot storage is unavailable')
    return path.endsWith('.gz')
      ? JSON.parse((await decompress(Buffer.from(await response.arrayBuffer()))).toString('utf8'))
      : response.json()
  }

  const loadRange = async (path: string, start: number, last: number) => {
    if (root) return streamBuffer(createReadStream(join(root, path), { start, end: last, signal: request.signal }))
    const response = await fetchBlob(path, `bytes=${start}-${last}`)
    const range = response.headers.get('Content-Range')
    if (response.status !== 206 || !range?.startsWith(`bytes ${start}-${last}/`)) {
      await response.body?.cancel()
      throw Error('Snapshot storage did not return the requested byte range')
    }
    return Buffer.from(await response.arrayBuffer())
  }

  const loadSharedJson = (path: string) => {
    const read = sharedReads.get(path) ?? loadJson(path)
    sharedReads.set(path, read)
    return read
  }

  const metadata = url ? metadataForRelease(url, end) : undefined
  const loadMetadata = (path: string) => metadata?.get(path) ?? loadSharedJson(path)
  const manifest = await loadMetadata('manifest.json')
  if (!manifest || typeof manifest !== 'object' || !('through' in manifest) || manifest.through !== end) {
    throw Error('The configured snapshot manifest could not be verified')
  }
  const isPacked = 'pageFormat' in manifest
  if (isPacked && manifest.pageFormat !== 'gzip-shards-v1') throw Error('Unsupported snapshot page format')
  metadata?.set('manifest.json', manifest)

  const folder = 'pages/' + wallet.slice(2, 4)
  const loadWallet = async (): Promise<unknown> => {
    if (!isPacked) return loadJson(`${folder}/${wallet}.json`)
    const path = `${folder}/index.json`
    const index = await loadMetadata(path)
    if (!index || typeof index !== 'object' || Array.isArray(index)) throw Error('Snapshot shard index is unavailable')
    metadata?.set(path, index)
    if (!Object.hasOwn(index, wallet)) return null
    const member = (index as Record<string, unknown>)[wallet]
    if (!Array.isArray(member) || member.length !== 2) throw Error('Invalid snapshot shard index')
    const [start, size] = member
    if (
      typeof start !== 'number' ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      typeof size !== 'number' ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      !Number.isSafeInteger(start + size - 1)
    ) {
      throw Error('Invalid snapshot byte range')
    }
    const compressed = await loadRange(`${folder}/data.bin`, start, start + size - 1)
    if (compressed.length !== size) throw Error('Incomplete snapshot byte range')
    return JSON.parse((await decompress(compressed)).toString('utf8'))
  }

  const item = await loadWallet()
  if (item === null) return null
  const {
    recap: { payload: storedPayload, identities },
    performance,
    eventTimes2026,
    snapshot,
    insights,
    presentation,
    story
  } = storedRecapSchema.parse(item)
  if (storedPayload.address !== wallet || snapshot !== end) throw Error('The stored recap does not match the request')
  const payload = filterStoredBestVault(storedPayload, performance)
  const loadReplay = async () => {
    if (!('digest' in manifest) || typeof manifest.digest !== 'string') return undefined
    const [market, packed] = await Promise.all([
      loadSharedJson('bundle-inputs/market.json.gz'),
      loadSharedJson(`bundle-inputs/${wallet.slice(2, 4)}.json.gz`)
    ])
    if (!market || !packed) return undefined
    const shard = bundleReplayShardSchema.parse(packed)
    if (shard.through !== end || shard.digest !== manifest.digest) {
      throw Error('Bundle inputs do not match the snapshot')
    }
    return { market, digest: manifest.digest, wallet: bundleReplayWalletSchema.parse(shard.wallets[wallet]) }
  }
  const replay = includeReplay ? await loadReplay() : undefined
  const clock = timeZone ? localHourClock(timeZone) : null
  return {
    payload: clock
      ? {
          ...payload,
          activity: {
            ...payload.activity,
            localHours: buildLocalActivityHours(
              eventTimes2026.map(([timestamp, type]) => ({ timestamp, type })),
              clock
            )
          }
        }
      : payload,
    identities,
    performance,
    ...(replay ? { replay } : {}),
    ...(insights && presentation && story ? { snapshotStory: { insights, presentation, story } } : {})
  }
}

export function loadStoredStory(address: string, request: Request, timeZone?: string | null) {
  return readStoredStory(address, request, new Map(), timeZone)
}

export type TStoredStory = NonNullable<Awaited<ReturnType<typeof readStoredStory>>>

export function loadStoredStories(addresses: string[], request: Request) {
  const sharedReads = new Map<string, Promise<unknown>>()
  const batchSize = 4
  type TStory = Awaited<ReturnType<typeof readStoredStory>>
  return Array.from({ length: Math.ceil(addresses.length / batchSize) }).reduce<Promise<TStory[]>>(
    async (pending, _, index) => {
      const stories = await pending
      const addressesInBatch = addresses.slice(index * batchSize, (index + 1) * batchSize)
      return stories.concat(
        await Promise.all(
          addressesInBatch.map((address) => readStoredStory(address, request, sharedReads, undefined, true))
        )
      )
    },
    Promise.resolve([])
  )
}

export function storedStoryResponse(request: Request, story: unknown, headers: HeadersInit) {
  const response = Response.json(story, { headers })
  response.headers.append('Vary', 'Accept')
  if (!response.body || request.headers.get('Accept')?.toLowerCase() !== 'application/gzip') return response
  response.headers.set('Content-Type', 'application/gzip')
  return new Response(response.body.pipeThrough(new CompressionStream('gzip')), { headers: response.headers })
}
