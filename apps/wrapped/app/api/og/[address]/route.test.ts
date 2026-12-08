import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { GET } from '@wrapped/app/api/og/[address]/route'
import { buildCards } from '@wrapped/lib/cards'
import { demo } from '@wrapped/test/fixtures/recap'
import { summaryPosterSvg } from '@wrapped/lib/summaryPoster'
import { fetchRecap } from '@wrapped/server/recap'
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'

vi.mock('@wrapped/server/recap', () => ({
  fetchRecap: vi.fn(async (address: string) => ({ ...demo, address }))
}))

vi.mock('@wrapped/server/storedRecap', () => ({
  loadStoredStory: vi.fn(),
  usesStoredRecaps: () => false
}))

const imageFor = (address: string) =>
  GET(new Request(`http://localhost/api/og/${address}?name=unverified.eth`), {
    params: Promise.resolve({ address })
  })

it('renders the blue public overview with the requested wallet label in a 1200 × 630 PNG', async () => {
  const card = buildCards(demo, undefined, undefined, [], [], undefined, undefined, { forPublicImage: true }).at(
    -1
  )!
  const artwork = card.summaryPersona ? await readFile(join(process.cwd(), 'public', card.summaryPersona.art), 'utf8') : undefined
  const firstSvg = summaryPosterSvg(card, 'og', artwork, '0x0000…0000')
  const secondSvg = summaryPosterSvg(card, 'og', artwork, '0x1111…1111')
  expect(firstSvg).toContain('0x0000…0000')
  expect(firstSvg).toContain('vaults held')
  expect(firstSvg).not.toContain('$')

  const first = await imageFor(demo.address)
  const second = await imageFor('0x1111111111111111111111111111111111111111')
  expect(first.status).toBe(200)
  expect(second.status).toBe(200)
  expect(first.headers.get('Content-Type')).toBe('image/png')

  const firstPng = Buffer.from(await first.arrayBuffer())
  const secondPng = Buffer.from(await second.arrayBuffer())
  expect(await sharp(firstPng).metadata()).toMatchObject({ width: 1200, height: 630 })
  expect(firstPng.equals(await sharp(Buffer.from(firstSvg)).png().toBuffer())).toBe(true)
  expect(secondPng.equals(await sharp(Buffer.from(secondSvg)).png().toBuffer())).toBe(true)
})

it('uses the default image when no recap is available', async () => {
  vi.mocked(fetchRecap).mockRejectedValueOnce(new Error('Unavailable'))
  const response = await imageFor(demo.address)
  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe('/wrapped-og-white.png')
  expect(response.headers.get('Cache-Control')).toBe('no-store')
})
