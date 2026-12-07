import { gunzipSync, gzipSync } from 'node:zlib'
import { GET as recap } from '@wrapped/app/api/recap/route'
import { demo } from '@wrapped/lib/demo'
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

function request(accept = 'application/gzip') {
  return new Request(
    'https://wrapped.test/api/recap?story=1&highlights=1&timeZone=Asia%2FKathmandu&address=' + wallet,
    {
      headers: { Accept: accept, 'x-vercel-oidc-token': 'oidc-test' }
    }
  )
}

describe('stored wallet shards', () => {
  beforeEach(() => {
    vi.stubEnv('WRAPPED_SNAPSHOT_DIR', '')
    vi.stubEnv('WRAPPED_SNAPSHOT_BLOB_URL', 'https://example.private.blob.vercel-storage.com/release')
    vi.stubEnv('WRAPPED_SNAPSHOT_END', through)
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '')
    vi.stubEnv('VERCEL', '1')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('reads one gzip member and returns a gzip-encoded story for that wallet', async () => {
    const snapshotStory = {
      insights: { population: 300, dust: false, comparisonEligible: true, lines: [] },
      presentation: {
        comparisons: {},
        utcPersona: 'Yearn Explorer',
        longestHold: null,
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
        longestHoldVault: null,
        missed: null,
        yearnYear: null
      }
    }
    const member = gzipSync(JSON.stringify({ ...record, ...snapshotStory }))
    const last = 100 + member.length - 1
    const byteRange = 'bytes=100-' + last
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ through, pageFormat: 'gzip-shards-v1' }))
      .mockResolvedValueOnce(Response.json({ [wallet]: [100, member.length] }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array(member), {
          status: 206,
          headers: { 'Content-Range': 'bytes 100-' + last + '/' + (last + 91) }
        })
      )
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
  })

  it('distinguishes a missing wallet from a shard that failed to return a byte range', async () => {
    const manifest = () => Response.json({ through, pageFormat: 'gzip-shards-v1' })
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(manifest())
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(manifest())
      .mockResolvedValueOnce(Response.json({ [wallet]: [100, 20] }))
      .mockResolvedValueOnce(new Response('whole shard'))
    vi.stubGlobal('fetch', fetcher)
    expect((await recap(request())).status).toBe(404)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect((await recap(request())).status).toBe(503)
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
