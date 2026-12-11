import { POST } from '@wrapped/app/api/share/route'
import { readSharedRecap, type TRecapShareSelection } from '@wrapped/lib/recapShare'
import { loadSharedRecap } from '@wrapped/server/sharedRecap'
import { verifyShareEnsName } from '@wrapped/server/shareIdentity'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import { loadStoredStory } from '@wrapped/server/storedRecap'
import { demo } from '@wrapped/test/fixtures/recap'
import { MAX_WRAPPED_BUNDLE_WALLETS } from '@yearn/wrapped-contract'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/storedRecap', () => ({
  loadStoredStory: vi.fn(),
  usesStoredRecaps: () => true
}))
vi.mock('@wrapped/server/storedBundle', () => ({ loadStoredBundle: vi.fn() }))
vi.mock('@wrapped/server/shareIdentity', () => ({ verifyShareEnsName: vi.fn() }))

const wallet = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const otherWallet = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const selection: TRecapShareSelection = {
  wallet,
  through: demo.period.end,
  hero: 'personality',
  stats: ['portfolio-return', null, 'vault-earnings'],
  identity: 'hidden'
}

const story = {
  payload: { ...demo, address: wallet },
  identities: [],
  performance: {
    address: wallet,
    generatedAt: demo.generatedAt,
    end: demo.period.end,
    balance: [],
    snapshots: [],
    families: [],
    issues: []
  }
}
const stored = new Map<string, string>()
const attempts = new Map<string, number>()
const redis = vi.fn<typeof fetch>(async (_input, init) => {
  const command = JSON.parse(init?.body as string)
  const [method, key] = command
  if (method === 'GET') return Response.json({ result: stored.get(key) ?? null })
  const [, script, keyCount, countKey, targetKey, capacity, value] = command
  if (method !== 'EVAL' || keyCount !== 2 || countKey !== 'wrapped:share:created-count')
    throw new Error('Unexpected Redis command')
  if (targetKey.startsWith('wrapped:share:limit:') && script.includes("'EXPIRE'") && value === 60) {
    if (stored.size >= capacity) return Response.json({ result: -1 })
    const next = (attempts.get(targetKey) ?? 0) + 1
    attempts.set(targetKey, next)
    return Response.json({ result: next })
  }
  if (!script.includes("'NX'") || typeof value !== 'string') throw new Error('Unexpected card write')
  if (stored.size >= capacity) return Response.json({ result: 'full' })
  if (stored.has(targetKey)) return Response.json({ result: 'collision' })
  stored.set(targetKey, value)
  return Response.json({ result: 'OK' })
})

const post = (body: unknown, headers?: Record<string, string>) =>
  POST(
    new Request('http://localhost/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  stored.clear()
  attempts.clear()
  vi.stubEnv('VERCEL', '')
  vi.stubEnv('WRAPPED_SHARE_MAX_CARDS', '')
  vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_URL', 'https://redis.example.test')
  vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', 'test-token')
  vi.stubGlobal('fetch', redis)
  vi.mocked(loadStoredStory).mockResolvedValue(story)
  vi.mocked(verifyShareEnsName).mockResolvedValue(false)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('freezes the selected snapshot stats in a permanent Redis key', async () => {
  const response = await post({ ...selection, value: '$9000', walletLabel: wallet })
  const result = await response.json()
  const { id } = result
  expect(response.status).toBe(201)
  expect(id).toMatch(/^[\w-]{16}$/)
  expect(result).toEqual({ id })
  const command = JSON.parse(redis.mock.calls[1]![1]!.body as string)
  expect(command.slice(2, 6)).toEqual([2, 'wrapped:share:created-count', 'wrapped:share:' + id, 100_000])
  const value = command[6]
  expect(value).not.toContain(wallet)
  expect(value).not.toContain('$9000')
  expect(await loadSharedRecap(id)).toMatchObject({
    year: '2026',
    selected: [{ value: '+7.42%' }, undefined, { value: '$184.75' }],
    sideStats: false
  })
  expect(loadStoredStory).toHaveBeenCalledTimes(1)

  await expect(loadSharedRecap('0123456789abcdef')).resolves.toBeNull()
  await expect(loadSharedRecap('invalid')).resolves.toBeNull()
  expect(redis).toHaveBeenCalledTimes(4)
})

it('uses the pooled recap and shows a generic bundle label in the return layout', async () => {
  const addresses = [otherWallet, wallet]
  vi.mocked(loadStoredBundle).mockResolvedValue({ ...story, payload: { ...story.payload, addresses } })
  const response = await post({
    ...selection,
    wallet: [wallet, otherWallet],
    hero: 'vault-earnings',
    stats: ['longest-hold', null],
    identity: 'address'
  })
  const { id } = await response.json()
  expect(response.status).toBe(201)
  expect(loadStoredBundle).toHaveBeenCalledWith(addresses, expect.any(Request))
  expect(await loadSharedRecap(id)).toMatchObject({
    walletLabel: 'Wallet bundle',
    hero: { value: '$184.75' },
    selected: [{ value: '320 days' }, undefined],
    sideStats: true
  })
  expect(verifyShareEnsName).not.toHaveBeenCalled()
})

it('never stores user-provided labels for bundles or free-form single-wallet labels', async () => {
  expect((await post({ ...selection, wallet: [wallet, otherWallet], identity: { name: 'family.eth' } })).status).toBe(
    400
  )
  expect((await post({ ...selection, identity: { name: 'Personal label' } })).status).toBe(400)
  expect(redis).toHaveBeenCalledTimes(2)
  expect(stored.size).toBe(0)
  expect(loadStoredStory).not.toHaveBeenCalled()
  expect(loadStoredBundle).not.toHaveBeenCalled()
})

it('rejects an ENS label that is not the addressed wallet and preserves stale selection checks', async () => {
  const named = { ...selection, identity: { name: 'sample.eth' } }
  expect((await post({ ...named, through: '2026-11-15' })).status).toBe(409)
  expect(verifyShareEnsName).not.toHaveBeenCalled()
  expect((await post(named)).status).toBe(400)
  expect(verifyShareEnsName).toHaveBeenCalledWith('sample.eth', wallet, expect.any(AbortSignal))
  expect(stored.size).toBe(0)
})

it('stores the canonical ENS label only after it resolves to the selected wallet', async () => {
  vi.mocked(verifyShareEnsName).mockResolvedValue(true)
  const response = await post({ ...selection, identity: { name: 'Sample.ETH' } })
  expect(response.status).toBe(201)
  const { id } = await response.json()
  expect(verifyShareEnsName).toHaveBeenCalledWith('sample.eth', wallet, expect.any(AbortSignal))
  expect(await loadSharedRecap(id)).toMatchObject({ walletLabel: 'sample.eth' })
})

it('rejects a bundle above the Wrapped cap before loading history or storing a card', async () => {
  const addresses = Array.from(
    { length: MAX_WRAPPED_BUNDLE_WALLETS + 1 },
    (_, index) => '0x' + (index + 1).toString(16).padStart(40, '0')
  )
  expect((await post({ ...selection, wallet: addresses })).status).toBe(400)
  expect(stored.size).toBe(0)
  expect(loadStoredBundle).not.toHaveBeenCalled()
})

it('rejects malformed selections before loading history and does not save stale selections', async () => {
  expect((await post({ ...selection, hero: 'made-up-hero' })).status).toBe(400)
  expect(loadStoredStory).not.toHaveBeenCalled()
  expect((await post({ ...selection, through: '2026-11-15' })).status).toBe(409)
  expect((await post({ ...selection, stats: ['missing-stat'] })).status).toBe(409)
  expect(stored.size).toBe(0)
})

it('throttles creation before loading history and does not use forwarding claims outside Vercel', async () => {
  attempts.set('wrapped:share:limit:unknown', 12)
  const request = new Request('https://wrapped.test/api/share', {
    method: 'POST',
    headers: { 'x-vercel-forwarded-for': '192.0.2.10' },
    body: JSON.stringify(selection)
  })
  const response = await POST(request)
  expect(response.status).toBe(429)
  expect(response.headers.get('Retry-After')).toBe('60')
  expect(request.bodyUsed).toBe(false)
  expect(loadStoredStory).not.toHaveBeenCalled()
  expect(stored.size).toBe(0)
})

it('rejects a declared oversized body untouched and bounds bodies without Content-Length', async () => {
  const body = JSON.stringify({ ...selection, padding: 'a'.repeat(4096) })
  const declared = new Request('https://wrapped.test/api/share', {
    method: 'POST',
    headers: { 'Content-Length': String(new TextEncoder().encode(body).byteLength) },
    body
  })
  expect((await POST(declared)).status).toBe(413)
  expect(declared.bodyUsed).toBe(false)
  expect(redis).not.toHaveBeenCalled()
  const unspecified = new Request('https://wrapped.test/api/share', { method: 'POST', body })
  expect((await POST(unspecified)).status).toBe(413)
  expect(redis).toHaveBeenCalledTimes(1)
  expect(loadStoredStory).not.toHaveBeenCalled()
  expect(stored.size).toBe(0)
})

it('uses separate opaque buckets for Vercel client addresses', async () => {
  vi.stubEnv('VERCEL', '1')
  const first = { 'x-vercel-forwarded-for': '192.0.2.10' }
  const second = { 'x-vercel-forwarded-for': '192.0.2.11' }
  expect((await post(selection, first)).status).toBe(201)
  const [bucket] = attempts.keys()
  expect(bucket).toMatch(/^wrapped:share:limit:[a-f0-9]{64}$/)
  attempts.set(bucket!, 12)
  expect((await post(selection, first)).status).toBe(429)
  expect((await post(selection, second)).status).toBe(201)
})

it('stops new links at capacity without expiring or blocking already-issued links', async () => {
  vi.stubEnv('WRAPPED_SHARE_MAX_CARDS', '1')
  const first = await post(selection)
  expect(first.status).toBe(201)
  const { id } = await first.json()
  expect((await post(selection)).status).toBe(503)
  expect(loadStoredStory).toHaveBeenCalledTimes(1)
  expect(stored.size).toBe(1)
  expect(await loadSharedRecap(id)).toMatchObject({ year: '2026' })
})

it('returns unavailable if the atomic save reaches capacity after the initial check', async () => {
  redis.mockResolvedValueOnce(Response.json({ result: 1 })).mockResolvedValueOnce(Response.json({ result: 'full' }))
  expect((await post(selection)).status).toBe(503)
  expect(loadStoredStory).toHaveBeenCalledTimes(1)
  expect(stored.size).toBe(0)
})

it('returns an actionable error when Redis credentials are missing', async () => {
  vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', '')
  expect((await post(selection)).status).toBe(503)
  expect(loadStoredStory).not.toHaveBeenCalled()
})

it('still reads version 1 fragment links', () => {
  const recap = JSON.stringify({
    version: 1,
    year: '2026',
    persona: 'Steady Stacker',
    stats: [
      { id: 'vaults-held', label: 'Vaults held', value: '3' },
      { id: 'vault-earnings', label: 'Known vault earnings', value: '$1.89', caveat: 'Legacy coverage note' },
      { id: 'portfolio-return', label: 'Return on covered vaults', value: '+4.33%' }
    ],
    sideStats: false
  })
  const card = readSharedRecap('#' + new URLSearchParams({ recap }))
  expect(card?.persona?.name).toBe('Steady Stacker')
  expect(card?.selected).toEqual([
    { id: 'vaults-held', label: 'Vaults held', value: '3' },
    { id: 'vault-earnings', label: 'Earned', value: '$1.89' },
    { id: 'portfolio-return', label: 'Portfolio return', value: '+4.33%' }
  ])
})
