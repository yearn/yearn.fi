import { loadVaultIdentities } from '@wrapped/server/vaultIdentities'
import { demo } from '@wrapped/test/fixtures/recap'
import { afterEach, expect, it, vi } from 'vitest'

const positions = Array.from({ length: 23 }, (_, index) => ({
  ...demo.vaults[0]!,
  address: '0x' + (index + 1).toString(16).padStart(40, '0'),
  label: 'Fixture vault ' + (index + 1)
}))

afterEach(() => vi.unstubAllGlobals())

it('bounds Kong concurrency and keeps an ordered identity for every position', async () => {
  const counts = { active: 0, peak: 0 }
  const kong = vi.fn<typeof fetch>(async (input) => {
    counts.active += 1
    counts.peak = Math.max(counts.peak, counts.active)
    await new Promise((resolve) => setTimeout(resolve, 1))
    counts.active -= 1
    const address = new URL(String(input)).pathname.split('/').at(-1)
    return address === positions[0]?.address
      ? Response.json({ chainId: 1, address, name: 'Kong identity' })
      : new Response(null, { status: 503 })
  })
  vi.stubGlobal('fetch', kong)
  const { vaults } = await loadVaultIdentities(positions, new AbortController().signal)
  expect(kong).toHaveBeenCalledTimes(positions.length)
  expect(counts.peak).toBe(8)
  expect(vaults.map(({ address }) => address)).toEqual(positions.map(({ address }) => address))
  expect(vaults[0]?.name).toBe('Kong identity')
  expect(vaults.at(-1)?.name).toBe(positions.at(-1)?.label)
})

it('uses fallbacks for the entire result without opening new batches after cancellation', async () => {
  const controller = new AbortController()
  const kong = vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Canceled', 'AbortError')), {
          once: true
        })
      })
  )
  vi.stubGlobal('fetch', kong)
  const result = loadVaultIdentities(positions, controller.signal)
  await vi.waitFor(() => expect(kong).toHaveBeenCalledTimes(8))
  controller.abort()
  const { vaults } = await result
  expect(kong).toHaveBeenCalledTimes(8)
  expect(vaults.map(({ name }) => name)).toEqual(positions.map(({ label }) => label))
})
