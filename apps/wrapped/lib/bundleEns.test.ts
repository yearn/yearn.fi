import { resolveBundleEnsName } from '@wrapped/lib/bundleEns'
import { resolveEnsName } from '@yearn/wallet-ui/ens'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@yearn/wallet-ui/ens', () => ({ resolveEnsName: vi.fn() }))

const client = { getEnsName: vi.fn(), getEnsAddress: vi.fn(), readContract: vi.fn() }
const wallets = ['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222'] as const

afterEach(() => {
  vi.resetAllMocks()
  vi.useRealTimers()
})

describe('bundle ENS greeting', () => {
  it.each([
    [null, null, undefined],
    [null, 'one.eth', 'one.eth'],
    ['one.eth', 'two.eth', undefined]
  ])('uses a name only when exactly one wallet has a verified name', async (first, second, expected) => {
    vi.mocked(resolveEnsName).mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    await expect(resolveBundleEnsName(client, [...wallets])).resolves.toBe(expected)
  })

  it('uses the anonymous greeting when a lookup fails or times out', async () => {
    vi.mocked(resolveEnsName).mockResolvedValueOnce('one.eth').mockRejectedValueOnce(new Error('RPC unavailable'))
    await expect(resolveBundleEnsName(client, [...wallets])).resolves.toBeUndefined()

    vi.useFakeTimers()
    vi.mocked(resolveEnsName)
      .mockResolvedValueOnce('one.eth')
      .mockImplementationOnce(() => new Promise(() => {}))
    const lookup = resolveBundleEnsName(client, [...wallets])
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(lookup).resolves.toBeUndefined()
  })
})
