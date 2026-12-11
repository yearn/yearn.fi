import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { POST as bundleRecap, GET as recap } from '@wrapped/app/api/recap/route'
import { buildCards } from '@wrapped/lib/cards'
import { demo } from '@wrapped/test/fixtures/recap'
import { wrappedBundleStorySchema } from '@yearn/wrapped-contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const wallet = '0x12' + 'a'.repeat(38)
const through = demo.period.end
const performance = {
  address: wallet,
  end: through,
  generatedAt: demo.generatedAt,
  balance: [],
  snapshots: [],
  families: [],
  issues: []
}
const record = {
  version: 1,
  snapshot: through,
  generatedAt: demo.generatedAt,
  recap: {
    payload: {
      ...demo,
      address: wallet,
      source: 'wrapped-snapshot',
      activity: { ...demo.activity, hours: Array.from({ length: 24 }, (_, hour) => Number(hour === 23)) }
    },
    identities: []
  },
  performance,
  eventTimes2026: [[Date.UTC(2026, 0, 1, 23) / 1000, 'deposits']]
}

const lifetimeVault = { chainId: 747474, address: '0x' + 'd'.repeat(40) }
const lifetimeHold = { days: 520, label: 'Archived vault' }
const snapshotStory = {
  insights: { population: 300, dust: false, comparisonEligible: true, lines: [] },
  presentation: {
    comparisons: {
      loyalty: {
        kind: 'rank',
        metric: 'longest_hold_days_lifetime',
        value: lifetimeHold.days,
        beaten: 86,
        population: 100,
        share: 0.14
      }
    },
    utcPersona: 'Yearn Explorer',
    longestHold: lifetimeHold,
    yearsRunning: 1,
    monthStreak: 0,
    heldFullPeriod: false,
    neverWithdrew: false,
    retiredVault: null
  },
  story: {
    ownMoves: 1,
    firstDeposit: null,
    earlyVaults: [],
    retiredVaults: [],
    longestHoldVault: lifetimeVault,
    missed: null,
    yearnYear: null
  }
}

function request(accept = 'application/gzip', address = wallet) {
  return new Request(
    'https://wrapped.test/api/recap?story=1&highlights=1&timeZone=Asia%2FKathmandu&address=' + address,
    {
      headers: { Accept: accept, 'x-vercel-oidc-token': 'oidc-test' }
    }
  )
}

describe('stored wallet shards', () => {
  beforeEach(() => {
    vi.stubEnv('WRAPPED_SNAPSHOT_DIR', '')
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', `https://${randomUUID()}.private.blob.vercel-storage.com/release`)
    vi.stubEnv('WRAPPED_SNAPSHOT_END', through)
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '')
    vi.stubEnv('VERCEL', '1')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('reads one gzip member and reuses metadata across requests to the same release', async () => {
    const member = gzipSync(JSON.stringify({ ...record, ...snapshotStory }))
    const last = 100 + member.length - 1
    const byteRange = 'bytes=100-' + last
    const manifest = () => Response.json({ through, pageFormat: 'gzip-shards-v1' })
    const index = () => Response.json({ [wallet]: [100, member.length] })
    const part = () =>
      new Response(new Uint8Array(member), {
        status: 206,
        headers: { 'Content-Range': 'bytes 100-' + last + '/' + (last + 91) }
      })
    const fetcher = vi.fn().mockImplementationOnce(manifest).mockImplementationOnce(index).mockImplementation(part)
    vi.stubGlobal('fetch', fetcher)

    const response = await recap(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/gzip')
    expect(response.headers.get('cache-control')).toContain('private, no-store')
    const body = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString())
    expect(body).toMatchObject({
      payload: {
        address: wallet,
        source: 'wrapped-snapshot',
        activity: { portfolioFlowDays: demo.activity.portfolioFlowDays }
      },
      performance,
      identities: [],
      snapshotStory
    })
    const hold = buildCards(body.payload, undefined, undefined, [], body.identities, body.snapshotStory).find(
      ({ id }) => id === 'loyalty'
    )
    expect(hold).toMatchObject({
      title: 'Your longest hold:',
      line: 'Just hanging out, compounding.',
      loyalty: { vault: { address: demo.vaults[0]!.address }, days: demo.vaults[0]!.longestStreakDays }
    })
    expect(hold?.loyalty?.period).toBeUndefined()
    expect(body.payload.highlights.vaultResults.pps.winner).toEqual(demo.highlights?.vaultResults?.pps.winner)
    expect(body.payload.activity.localHours.counts[4]).toBe(1)
    expect(Object.keys(body).sort()).toEqual(['identities', 'payload', 'performance', 'snapshotStory'])
    expect(fetcher.mock.calls.map(([url]) => url.pathname)).toEqual([
      '/release/manifest.json',
      '/release/pages/12/index.json',
      '/release/pages/12/data.bin'
    ])
    expect(fetcher.mock.calls[2]?.[1]).toMatchObject({
      redirect: 'error',
      headers: { Authorization: 'Bearer oidc-test', Range: byteRange, 'Accept-Encoding': 'identity' }
    })

    expect((await recap(request())).status).toBe(200)
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls[3]?.[0].pathname).toBe('/release/pages/12/data.bin')

    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', process.env.WRAPPED_SNAPSHOT_BLOB_URL + '-rebuilt')
    fetcher.mockImplementationOnce(manifest).mockImplementationOnce(index)
    expect((await recap(request())).status).toBe(200)
    expect(fetcher.mock.calls.slice(4).map(([url]) => url.pathname)).toEqual([
      '/release-rebuilt/manifest.json',
      '/release-rebuilt/pages/12/index.json',
      '/release-rebuilt/pages/12/data.bin'
    ])
  })

  it('refreshes the latest pointer and its shard index when a cutoff is rebuilt', async () => {
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', new URL('/latest.json', process.env.WRAPPED_SNAPSHOT_BLOB_URL).href)
    vi.stubEnv('WRAPPED_SNAPSHOT_END', '')
    const first = 'a'.repeat(64)
    const second = 'b'.repeat(64)
    const member = gzipSync(JSON.stringify(record))
    const part = (offset: number) =>
      new Response(new Uint8Array(member), {
        status: 206,
        headers: { 'Content-Range': `bytes ${offset}-${offset + member.length - 1}/*` }
      })
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ version: 1, through, digest: first }))
      .mockResolvedValueOnce(Response.json({ through, digest: first, pageFormat: 'gzip-shards-v1' }))
      .mockResolvedValueOnce(Response.json({ [wallet]: [0, member.length] }))
      .mockResolvedValueOnce(part(0))
      .mockResolvedValueOnce(Response.json({ version: 1, through, digest: second }))
      .mockResolvedValueOnce(Response.json({ through, digest: second, pageFormat: 'gzip-shards-v1' }))
      .mockResolvedValueOnce(Response.json({ [wallet]: [10, member.length] }))
      .mockResolvedValueOnce(part(10))
    vi.stubGlobal('fetch', fetcher)

    const responses = [await recap(request('application/json')), await recap(request('application/json'))]
    expect(responses.map(({ status }) => status)).toEqual([200, 200])
    expect(await responses[1]?.json()).toMatchObject({ payload: { period: { end: through } } })
    expect(fetcher.mock.calls.map(([url]) => url.pathname + url.search)).toEqual(
      [first, second].flatMap((digest) => [
        '/latest.json?cache=0',
        `/packed-${digest}/manifest.json`,
        `/packed-${digest}/pages/12/index.json`,
        `/packed-${digest}/pages/12/data.bin`
      ])
    )
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      cache: 'no-store',
      redirect: 'error',
      headers: { Authorization: 'Bearer oidc-test' }
    })
  })

  it.each([
    { through, digest: 'b'.repeat(64) },
    { through: '2026-01-01', digest: 'a'.repeat(64) }
  ])('rejects a release manifest that disagrees with the latest pointer', async (manifest) => {
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', new URL('/latest.json', process.env.WRAPPED_SNAPSHOT_BLOB_URL).href)
    vi.stubEnv('WRAPPED_SNAPSHOT_END', '')
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ version: 1, through, digest: 'a'.repeat(64) }))
      .mockResolvedValueOnce(Response.json(manifest))
    vi.stubGlobal('fetch', fetcher)

    expect((await recap(request('application/json'))).status).toBe(503)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('replaces a dust Best Vault winner when reading the requested local gzip member', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wrapped-shards-'))
    try {
      vi.stubEnv('WRAPPED_SNAPSHOT_DIR', root)
      vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', '')
      const fetcher = vi.fn()
      vi.stubGlobal('fetch', fetcher)

      const folder = join(root, 'pages', '12')
      await mkdir(folder, { recursive: true })
      const sibling = gzipSync(JSON.stringify({ address: 'neighbor' }))
      const highlights = demo.highlights!
      const dust = highlights.vaultResults!.pps.winner!
      const { chainId, address, label } = demo.vaults[2]!
      const points = [
        { date: '2026-08-01', value: 100 },
        { date: '2026-10-30', value: 103.25 }
      ]
      const candidate = {
        chainId,
        address,
        label,
        returnPct: 3.25,
        drawdown: null,
        contributionPp: null,
        baselineDate: points[0]!.date,
        endDate: points[1]!.date,
        points
      }
      const vaultBalances = [
        {
          date: points[0]!.date,
          vaults: [
            { chainId: dust.chainId, address: dust.address, usd: 0.01 },
            { chainId, address, usd: 0.1 }
          ]
        },
        {
          date: through,
          vaults: [
            { chainId: dust.chainId, address: dust.address, usd: 0.02 },
            { chainId, address, usd: 0 }
          ]
        }
      ]
      const member = gzipSync(
        JSON.stringify({
          ...record,
          recap: {
            ...record.recap,
            payload: { ...record.recap.payload, highlights: { ...highlights, vaultBalances } }
          },
          performance: { ...performance, families: [candidate] }
        })
      )
      await Promise.all([
        writeFile(join(root, 'manifest.json'), JSON.stringify({ through, pageFormat: 'gzip-shards-v1' })),
        writeFile(join(folder, 'index.json'), JSON.stringify({ [wallet]: [sibling.length, member.length] })),
        writeFile(join(folder, 'data.bin'), Buffer.concat([sibling, member]))
      ])
      const response = await recap(request('application/json'))
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.payload.address).toBe(wallet)
      expect(body.payload.vaults).toEqual(demo.vaults)
      expect(body.payload.highlights.vaultResults.earnings).toEqual(highlights.vaultResults?.earnings)
      const card = buildCards(body.payload).find(({ id }) => id === 'best-pps')
      expect(card?.resultVault).toEqual({ chainId, address, label, pct: 3.25, points })
      expect(fetcher).not.toHaveBeenCalled()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it.each([true, false])('replays a pooled story with pre-year events available: %s', async (withPreYearHistory) => {
    const useLatest = withPreYearHistory
    const other = '0x12' + 'b'.repeat(38)
    const bundle = 'bundle-growth:v1:' + createHash('sha256').update([wallet, other].join(',')).digest('hex')
    const rank = (metric: string, value: number, beaten: number, population = 100) => ({
      kind: 'rank',
      metric,
      value,
      beaten,
      population,
      share: (population - beaten) / population
    })
    const vaults = rank('vault_count', 6, 80)
    const growth = rank('return_pct', 5, 75)
    const loyalty = rank('longest_hold_days_lifetime', 548, 89)
    const hold = { days: loyalty.value, label: 'Lifetime vault' }
    const rhythm = rank('moves', 40, 82)
    const earlyVault = {
      chainId: 1,
      address: demo.vaults[0]!.address,
      label: 'Early vault',
      launchedAt: Date.UTC(2026, 0, 1) / 1000,
      day: 7,
      depositedAfter: 0.96
    }
    const members = [
      {
        ...record,
        ...snapshotStory,
        recap: {
          ...record.recap,
          payload: {
            ...record.recap.payload,
            highlights: {
              ...record.recap.payload.highlights!,
              vaultBalances: [{ date: through, vaults: [{ chainId: 1, address: demo.vaults[0]!.address, usd: 0.01 }] }]
            }
          }
        },
        presentation: {
          ...snapshotStory.presentation,
          comparisons: { vaults, growth, loyalty: rank('longest_hold_days_lifetime', 900, 99), rhythm },
          longestHold: { days: 900, label: 'Dust vault' }
        },
        story: {
          ...snapshotStory.story,
          longestHoldVault: { chainId: 1, address: demo.vaults[0]!.address }
        }
      },
      {
        ...record,
        ...snapshotStory,
        recap: {
          ...record.recap,
          payload: {
            ...record.recap.payload,
            address: other,
            return: { ...demo.return, pct: null, isComplete: false, partial: { pct: 12, points: demo.return.points } }
          }
        },
        performance: { ...performance, address: other },
        presentation: {
          ...snapshotStory.presentation,
          comparisons: {
            vaults: rank('vault_count', 5, 90, 200),
            growth: rank('return_pct', 12, 95),
            loyalty,
            rhythm: rank('moves', 39, 93)
          },
          longestHold: hold
        },
        story: { ...snapshotStory.story, earlyVaults: [earlyVault] }
      }
    ].map((page) => gzipSync(JSON.stringify(page)))
    const [first, second] = members as [Buffer, Buffer]
    const shardSize = first.length + second.length
    const part = (bytes: Buffer, offset: number) =>
      new Response(new Uint8Array(bytes), {
        status: 206,
        headers: { 'Content-Range': `bytes ${offset}-${offset + bytes.length - 1}/${shardSize}` }
      })
    const digest = 'd'.repeat(64)
    const envelope = { version: 1, through, digest }
    const prefix = useLatest ? `/packed-${digest}` : '/release'
    const pointer = vi
      .fn()
      .mockImplementationOnce(() => Response.json(envelope))
      .mockImplementation(() => Response.json({ ...envelope, digest: 'e'.repeat(64) }))
    if (useLatest) {
      vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', new URL('/latest.json', process.env.WRAPPED_SNAPSHOT_BLOB_URL).href)
      vi.stubEnv('WRAPPED_SNAPSHOT_END', '')
    }
    const gzip = (body: unknown) => new Response(new Uint8Array(gzipSync(JSON.stringify(body))))
    const vault = demo.vaults[0]!.address
    const tx = '0x' + '1'.repeat(64)
    const ts = Date.UTC(2026, 0, 2) / 1000
    const transfer = {
      kind: 'transfer',
      id: 'internal',
      chainId: 1,
      vaultAddress: vault,
      familyVaultAddress: vault,
      isStakingVault: false,
      blockNumber: 1,
      blockTimestamp: ts,
      logIndex: 1,
      transactionHash: tx,
      transactionFrom: wallet,
      sender: wallet,
      receiver: other,
      shares: '1',
      scopes: { address: true, tx: true }
    }
    const replay = (opening: string, closing: string, counterparty: string) => ({
      positions: [{ chainId: 1, address: vault, opening, changes: [[ts, closing]], incomplete: false }],
      events: [transfer],
      activity: [[ts, 'transfers', 'internal', counterparty]]
    })
    const openingDay = Date.UTC(2026, 0, 1) / 1000
    const transferredBeforeYear = openingDay - 90 * 86_400
    const beganBeforeYear = openingDay - 180 * 86_400
    const days = (Date.parse(through) - Date.UTC(2026, 0, 1)) / 86_400_000 + 1
    const ones = Array<number>(days + 1).fill(1)
    const market = {
      pps: { [`1:${vault}`]: [...ones.slice(1), 1.1] },
      prices: { [`ethereum:${wallet}`]: ones },
      vaults: [
        {
          chainId: 1,
          address: vault,
          shareSymbol: 'yvUSD',
          shareDecimals: 0,
          isHidden: false,
          asset: { address: wallet, decimals: 0, symbol: 'USD' }
        }
      ]
    }
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      switch (url.pathname) {
        case '/latest.json':
          return pointer()
        case prefix + '/manifest.json':
          return Response.json({ through, digest, pageFormat: 'gzip-shards-v1' })
        case prefix + '/pages/12/index.json':
          return Response.json({ [wallet]: [0, first.length], [other]: [first.length, second.length] })
        case prefix + '/pages/12/data.bin':
          return new Headers(init?.headers).get('Range') === `bytes=0-${first.length - 1}`
            ? part(first, 0)
            : part(second, first.length)
        case prefix + '/bundle-inputs/market.json.gz':
          return gzip({ ...envelope, market })
        case prefix + '/bundle-inputs/12.json.gz':
          return gzip({
            ...envelope,
            wallets: {
              [wallet]: {
                ...replay('1', '0', other),
                ...(withPreYearHistory && { preYearPositionDeltas: [[1, vault, transferredBeforeYear, '1']] })
              },
              [other]: {
                ...replay('0', '1', wallet),
                ...(withPreYearHistory && {
                  preYearPositionDeltas: [
                    [1, vault, beganBeforeYear, '1'],
                    [1, vault, transferredBeforeYear, '-1']
                  ]
                })
              }
            }
          })
        default:
          throw Error(`Unexpected path ${url.pathname}`)
      }
    })
    vi.stubGlobal('fetch', fetcher)
    const response = await bundleRecap(
      new Request('https://wrapped.test/api/recap', {
        method: 'POST',
        headers: { Accept: 'application/gzip', 'x-vercel-oidc-token': 'oidc-test' },
        body: JSON.stringify({ addresses: [other, wallet, wallet] })
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/gzip')
    const body = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString())
    expect(body).toMatchObject({
      payload: {
        address: bundle,
        addresses: [wallet, other],
        source: 'wrapped-snapshot',
        period: { end: through },
        activity: { transfers: 0 },
        vaults: [
          {
            address: vault,
            longestStreakDays: days,
            longestOverlappingStreakDays: withPreYearHistory ? days + 180 : null,
            stillHolding: true
          }
        ]
      },
      bundleFacts: {
        through,
        comparisons: { vaults, growth, loyalty, rhythm },
        longestHold: { ...lifetimeVault, ...hold },
        earlyVault
      }
    })
    const holdCard = buildCards(
      body.payload,
      undefined,
      undefined,
      [],
      body.identities,
      undefined,
      body.bundleFacts
    ).find(({ id }) => id === 'loyalty')
    expect(holdCard).toMatchObject({
      line: 'Just hanging out, compounding.',
      loyalty: { vault: { address: vault }, days: withPreYearHistory ? days + 180 : days }
    })
    expect(holdCard?.loyalty?.period).toBeUndefined()
    expect(body.payload.return.pct).toBeCloseTo(10)
    const balanceDates = Array.from({ length: days }, (_, i) =>
      new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)
    )
    expect(body.payload.highlights.vaultBalances.map(({ date }: { date: string }) => date)).toEqual(balanceDates)
    expect(fetcher.mock.calls.map(([url]) => url.pathname).sort()).toEqual(
      [
        ...(useLatest ? ['/latest.json'] : []),
        prefix + '/bundle-inputs/12.json.gz',
        prefix + '/bundle-inputs/market.json.gz',
        prefix + '/manifest.json',
        prefix + '/pages/12/data.bin',
        prefix + '/pages/12/data.bin',
        prefix + '/pages/12/index.json'
      ].sort()
    )
  })

  it('distinguishes a missing wallet from a shard that failed to return a byte range', async () => {
    const manifest = () => Response.json({ through, pageFormat: 'gzip-shards-v1' })
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(manifest())
      .mockResolvedValueOnce(Response.json({ [wallet]: [100, 20] }))
      .mockResolvedValueOnce(new Response('whole shard'))
    vi.stubGlobal('fetch', fetcher)
    expect((await recap(request('application/gzip', '0x12' + 'c'.repeat(38)))).status).toBe(404)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect((await recap(request())).status).toBe(503)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['an HTTP outage', () => new Response(null, { status: 503 })],
    ['a timeout', () => Promise.reject(new DOMException('Blob read timed out', 'TimeoutError'))],
    [
      'a failed response body',
      () =>
        new Response(
          new ReadableStream({ start: (controller) => controller.error(new TypeError('Connection closed')) })
        )
    ]
  ])('serves a complete live story after %s at the Blob pointer', async (_, blobResponse) => {
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', new URL('/latest.json', process.env.WRAPPED_SNAPSHOT_BLOB_URL).href)
    vi.stubEnv('YEARN_HOLDINGS_URL', 'https://holdings.test')
    const liveThrough = '2026-12-09'
    const balancePoint = { date: liveThrough, value: 246, coverage: 'complete' }
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = new URL(input)
      if (url.pathname === '/latest.json') return blobResponse()
      if (url.pathname === '/api/holdings/wrapped') {
        expect(url.searchParams.get('highlights')).toBe('1')
        expect(url.searchParams.get('timeZone')).toBe('Asia/Kathmandu')
        return Response.json({
          ...demo,
          address: wallet.toUpperCase().replace('0X', '0x'),
          period: { ...demo.period, end: liveThrough }
        })
      }
      if (url.pathname === '/api/holdings/history') {
        return Response.json({ address: wallet, dataPoints: [balancePoint] })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetcher)

    const response = await recap(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/gzip')
    const story = wrappedBundleStorySchema.parse(
      JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString())
    )
    expect(story.payload).toMatchObject({ address: wallet, source: 'yearn-holdings', period: { end: liveThrough } })
    expect(story.payload.addresses).toBeUndefined()
    expect(story.performance).toMatchObject({ address: wallet, end: liveThrough, balance: [balancePoint] })
    expect(story.identities).toHaveLength(demo.vaults.length)
    expect(story.snapshotStory).toBeUndefined()
  })

  it.each([
    [502, 503],
    [404, 404]
  ])('returns live status %i as %i after a Blob outage', async (upstream, status) => {
    vi.stubEnv('YEARN_HOLDINGS_URL', 'https://holdings.test')
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: upstream }))
    vi.stubGlobal('fetch', fetcher)

    const response = await recap(request('application/json'))
    expect(response.status).toBe(status)
    expect(response.headers.get('retry-after')).toBe(status === 503 ? '5' : null)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('recalculates the whole bundle when only one stored wallet fails to load', async () => {
    vi.stubEnv('YEARN_HOLDINGS_URL', 'https://holdings.test')
    const other = '0x34' + 'b'.repeat(38)
    const addresses = [wallet, other]
    const address = 'bundle-growth:v1:' + 'e'.repeat(64)
    const timeZone = 'Asia/Kathmandu'
    const liveThrough = '2026-12-09'
    const livePayload = { ...demo, address, addresses, period: { ...demo.period, end: liveThrough } }
    const liveHistory = { address, summary: { isComplete: true, totalVaults: 0 }, dataPoints: [], familySeries: [] }
    const fetcher = vi.fn(async (input: URL | string, _options?: RequestInit) => {
      const { pathname } = new URL(input)
      if (pathname === '/release/manifest.json') return Response.json({ through })
      if (pathname === `/release/pages/12/${wallet}.json`) return Response.json({ ...record, ...snapshotStory })
      if (pathname === `/release/pages/34/${other}.json`) return new Response(null, { status: 503 })
      if (pathname === '/api/holdings/wrapped') return Response.json({ payload: livePayload, history: liveHistory })
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', fetcher)

    const response = await bundleRecap(
      new Request('https://wrapped.test/api/recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-vercel-oidc-token': 'oidc-test' },
        body: JSON.stringify({ addresses, timeZone })
      })
    )
    expect(response.status).toBe(200)
    const story = wrappedBundleStorySchema.parse(await response.json())
    expect(story.payload).toMatchObject({ address, addresses, source: 'yearn-holdings', period: { end: liveThrough } })
    expect(story.performance).toMatchObject({ address, end: liveThrough })
    expect(story.snapshotStory).toBeUndefined()
    expect(fetcher.mock.calls.filter(([url]) => new URL(url).hostname === 'holdings.test')).toEqual([
      [
        new URL('https://holdings.test/api/holdings/wrapped'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ addresses, timeZone }) })
      ]
    ])
  })

  it('keeps reading an individual JSON page and honors a client that declines gzip', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ through }))
      .mockResolvedValueOnce(Response.json(record))
    vi.stubGlobal('fetch', fetcher)
    const response = await recap(request('application/json'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect((await response.json()).payload.address).toBe(wallet)
    expect(fetcher.mock.calls[1]?.[0].pathname).toBe('/release/pages/12/' + wallet + '.json')
  })
})
