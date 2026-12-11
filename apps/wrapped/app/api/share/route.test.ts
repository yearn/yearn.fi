import { POST } from '@wrapped/app/api/share/route'
import { readSharedRecap, type TRecapShareSelection } from '@wrapped/lib/recapShare'
import { loadSharedRecap } from '@wrapped/server/sharedRecap'
import { loadStoredBundle } from '@wrapped/server/storedBundle'
import { loadStoredStory } from '@wrapped/server/storedRecap'
import { demo } from '@wrapped/test/fixtures/recap'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/storedRecap', () => ({
  loadStoredStory: vi.fn(),
  usesStoredRecaps: () => true
}))
vi.mock('@wrapped/server/storedBundle', () => ({ loadStoredBundle: vi.fn() }))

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
const redis = vi.fn<typeof fetch>(async (_input, init) => {
  const command = JSON.parse(init?.body as string)
  const [method, key, value, condition] = command
  if (method === 'GET') return Response.json({ result: stored.get(key) ?? null })
  if (method !== 'SET' || condition !== 'NX' || command.length !== 4) throw new Error('Unexpected Redis command')
  if (stored.has(key)) return Response.json({ result: null })
  stored.set(key, value)
  return Response.json({ result: 'OK' })
})

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  stored.clear()
  vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_URL', 'https://redis.example.test')
  vi.stubEnv('WRAPPED_RATE_LIMIT_REDIS_TOKEN', 'test-token')
  vi.stubGlobal('fetch', redis)
  vi.mocked(loadStoredStory).mockResolvedValue(story)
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
  const command = JSON.parse(redis.mock.calls[0]![1]!.body as string)
  const value = command[2]
  expect(command).toEqual(['SET', 'wrapped:share:' + id, value, 'NX'])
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
  expect(redis).toHaveBeenCalledTimes(3)
})

it('uses the pooled bundle recap and keeps the chosen display name and return layout', async () => {
  const addresses = [otherWallet, wallet]
  vi.mocked(loadStoredBundle).mockResolvedValue({ ...story, payload: { ...story.payload, addresses } })
  const response = await post({
    ...selection,
    wallet: [wallet, otherWallet],
    hero: 'vault-earnings',
    stats: ['longest-hold', null],
    identity: { name: 'Family vaults' }
  })
  const { id } = await response.json()
  expect(response.status).toBe(201)
  expect(loadStoredBundle).toHaveBeenCalledWith(addresses, expect.any(Request))
  expect(await loadSharedRecap(id)).toMatchObject({
    walletLabel: 'Family vaults',
    hero: { value: '$184.75' },
    selected: [{ value: '320 days' }, undefined],
    sideStats: true
  })
})

it('rejects malformed or stale selections before writing to Redis', async () => {
  expect((await post({ ...selection, hero: 'made-up-hero' })).status).toBe(400)
  expect((await post({ ...selection, through: '2026-11-15' })).status).toBe(409)
  expect((await post({ ...selection, stats: ['missing-stat'] })).status).toBe(409)
  expect(redis).not.toHaveBeenCalled()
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
