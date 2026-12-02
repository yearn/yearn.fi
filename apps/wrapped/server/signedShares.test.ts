import { GET as recap } from '@wrapped/app/api/recap/route'
import { GET as imageResponse } from '@wrapped/app/og/route'
import { GET as redirect } from '@wrapped/app/r/[...slug]/route'
import { buildDeck } from '@wrapped/lib/cards'
import { demo } from '@wrapped/lib/demo'
import { checkedName } from '@wrapped/server/share'
import { readPreview, signDeck, verifiedFields } from '@wrapped/server/signedShares'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('next/og', () => ({
  ImageResponse: class extends Response {
    constructor(_: unknown, options: ResponseInit) {
      super(null, options)
    }
  }
}))
vi.mock('@wrapped/server/share', () => ({ checkedName: vi.fn(), addressForSubject: async (s: string) => s }))
vi.mock('@wrapped/server/vaultIdentities', () => ({ loadVaultIdentities: async () => ({ vaults: [] }) }))
beforeEach(() => vi.stubEnv('WRAPPED_SHARE_SECRET', 'a test signing key for the wrapped suite'))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
function snapshot() {
  const query = new URLSearchParams(signDeck(demo.address, buildDeck(demo)).summary!.usd)
  query.set('address', demo.address)
  query.set('ens', '1')
  return query
}
it('signs only the story built by the server and preserves it through a short link', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json(demo, { headers: { 'X-Wrapped-History-Cache': 'hit' } }))
  )
  const res = await recap(new Request('https://example.test/api/recap?story=1&usd=987654&address=' + demo.address))
  expect(res.headers.get('X-Wrapped-History-Cache')).toBe('hit')
  const fields = new URLSearchParams((await res.json()).signedShares.summary.usd)
  expect(fields.get('usd')).toBe(String(demo.highlights!.vaultResults!.earnings.totalUsd))
  fields.delete('card')
  const path = [demo.address, 'summary']
  const short = await redirect(new Request('https://example.test/r/' + path.join('/') + '?' + fields), {
    params: Promise.resolve({ slug: path })
  })
  expect(verifiedFields(new URL(short.headers.get('location')!).searchParams)?.get('card')).toBe('summary')
})
it.each([
  ['usd', '9999'],
  ['pct', '9'],
  ['days', '55'],
  ['p', 'Night Owl'],
  ['vault', 'Forged'],
  ['address', '0x' + '1'.repeat(40)],
  ['card', 'earned'],
  ['m', 'hidden'],
  ['demo', '1']
])('rejects changes to %s before reverse ENS', async (field, value) => {
  const query = snapshot()
  query.set(field, value)
  expect(await readPreview(query)).toBeNull()
  expect(checkedName).not.toHaveBeenCalled()
})
it('rejects unsigned, duplicate and cross-subject snapshots', async () => {
  const unsigned = snapshot()
  unsigned.delete('sig')
  expect(await readPreview(unsigned)).toBeNull()
  const duplicate = snapshot()
  duplicate.append('usd', '1')
  expect(await readPreview(duplicate)).toBeNull()
  const demoOnly = snapshot()
  demoOnly.delete('address')
  demoOnly.set('demo', '1')
  expect(await readPreview(demoOnly)).toBeNull()
  expect(checkedName).not.toHaveBeenCalled()
  vi.mocked(checkedName).mockResolvedValue('holder.eth')
  expect((await readPreview(snapshot()))?.name).toBe('holder.eth')
})
it('fails closed after rotating or removing the key', () => {
  const query = snapshot()
  vi.stubEnv('WRAPPED_SHARE_SECRET', 'another signing key for the test')
  expect(verifiedFields(query)).toBeNull()
  vi.stubEnv('WRAPPED_SHARE_SECRET', '')
  expect(verifiedFields(query)).toBeNull()
  expect(signDeck(demo.address, buildDeck(demo))).toEqual({})
})

it('uses a short public image cache for a verified name and never resolves unsigned names', async () => {
  const raw = snapshot()
  vi.mocked(checkedName).mockResolvedValue('holder.eth')
  expect((await imageResponse(new Request('https://wrapped.test/og?' + raw))).headers.get('Cache-Control')).toBe(
    'public, max-age=60, s-maxage=300'
  )
  raw.delete('sig')
  expect((await imageResponse(new Request('https://wrapped.test/og?' + raw))).headers.get('Cache-Control')).toBe(
    'public, max-age=3600, s-maxage=3600'
  )
  expect(checkedName).toHaveBeenCalledTimes(1)
})
