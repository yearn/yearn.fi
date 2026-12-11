import { STYFI_ADDRESS, YVUSDC_REWARD_ADDRESS } from '@pages/portfolio/governance/constants'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getWrappedGovernance } from '@/server/lib/holdings/services/wrappedGovernance'

const { rpc } = vi.hoisted(() => ({
  rpc: { getLogs: vi.fn(), getBlock: vi.fn(), readContract: vi.fn(), getCode: vi.fn(), simulateContract: vi.fn() }
}))
vi.mock('next/cache', () => ({ unstable_cache: (callback: (url: string) => Promise<unknown>) => callback }))
vi.mock('viem', async (original) => ({ ...(await original<typeof import('viem')>()), createPublicClient: () => rpc }))
vi.mock('./prices', () => ({
  getChainPrefix: () => 'ethereum',
  fetchHistoricalPrices: async (_tokens: unknown, [cutoff]: number[]) =>
    new Map([['ethereum:' + YVUSDC_REWARD_ADDRESS.toLowerCase(), new Map([[cutoff, 1.12]])]])
}))
const wallet = '0x' + 'ab'.repeat(20)
const other = '0x' + 'cd'.repeat(20)
const start = Date.UTC(2026, 0, 1) / 1000
const end = start + 86400
function setup(held: boolean) {
  vi.stubEnv('RPC_URI_FOR_1', 'http://example.invalid')
  rpc.getBlock.mockImplementation(async ({ blockNumber = 8000n } = {}) => ({
    number: blockNumber,
    timestamp: BigInt(start - 1200) + blockNumber * 12n
  }))
  rpc.getLogs.mockResolvedValue([{ args: { rewards: 1000000n } }])
  rpc.getCode.mockResolvedValue('0x01')
  rpc.readContract.mockImplementation(async ({ address, functionName }: { address: string; functionName: string }) => {
    if (functionName === 'decimals') return 6
    if (functionName === 'streams') return [0n, 0n, 0n]
    if (functionName === 'locks') return [0n, 0n, 0n]
    if (functionName === 'balanceOf' && address === STYFI_ADDRESS && held) return 10n ** 18n
    return 0n
  })
  rpc.simulateContract.mockImplementation(async ({ blockNumber }) => ({
    result: blockNumber < 100n ? 2000000n : 5000000n
  }))
  const provider = vi.fn(async (url: URL | string) =>
    String(url).includes('blockscout')
      ? Response.json({ status: '1', result: [{ data: '0x0f4240' }] })
      : Response.json({
          chainId: 1,
          block: { timestamp: end },
          proposals: [
            {
              id: '4',
              status: 'FAILED',
              votingAddress: other,
              events: [
                {
                  type: 'vote',
                  account: wallet,
                  log: { timestamp: start, transactionHash: '0x' + '12'.repeat(32) },
                  yea: '10000'
                },
                { type: 'vote', account: other, log: { timestamp: start - 1 }, yea: '0' }
              ]
            }
          ]
        })
  )
  vi.stubGlobal('fetch', provider)
  return provider
}
describe('Wrapped governance', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })
  it('deduplicates bundle members and counts paid rewards plus the change in pending shares', async () => {
    setup(true)
    const data = await getWrappedGovernance([wallet, other, wallet], start, end)
    expect(data?.snapshots[0]?.values[0]).toBe(2)
    expect(data?.rewardSharePriceUsd).toBe(1.12)
    expect(data?.rewards).toBe(8)
    expect(data?.rewardBreakdown).toEqual({ claimed: 0, unclaimed: 8 })
    expect(data?.ballots).toHaveLength(1)
    expect(data?.ballots?.[0]).toMatchObject({ wallet, yesPct: 100, status: 'FAILED' })
  })
  it('excludes opening rewards from claims and reports the remaining year earnings', async () => {
    setup(true)
    rpc.getLogs.mockResolvedValue([{ args: { rewards: 3500000n } }])
    const data = await getWrappedGovernance([wallet], start, end)
    expect(data?.rewardBreakdown).toEqual({ claimed: 1.5, unclaimed: 5 })
    expect(data?.rewards).toBe(6.5)
  })
  it('retains ballots and uses Blockscout claims when the archive RPC rejects the log range', async () => {
    const provider = setup(true)
    rpc.getLogs.mockRejectedValueOnce(new Error('range unavailable'))
    const data = await getWrappedGovernance([wallet], start, end)
    expect(data?.ballots).toHaveLength(1)
    expect(data?.rewardBreakdown).toEqual({ claimed: 0, unclaimed: 4 })
    expect(provider).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/eth\.blockscout\.com\/api\?/),
      expect.objectContaining({ cache: 'no-store' })
    )
  })
  it.each(['data.dao-ops.com', 'eth.blockscout.com'])('rejects and cancels an oversized %s stream', async (host) => {
    const provider = setup(true)
    if (host === 'eth.blockscout.com') rpc.getLogs.mockRejectedValueOnce(new Error('range unavailable'))

    const original = provider.getMockImplementation()!
    const cancel = vi.fn()
    const chunk = new Uint8Array(512 * 1024)
    let reads = 0
    provider.mockImplementation(async (url) => {
      if (new URL(url).hostname !== host) return original(url)
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            reads += 1
            if (reads === 8) controller.close()
            else controller.enqueue(chunk)
          },
          cancel
        })
      )
    })

    await expect(getWrappedGovernance([wallet], start, end)).rejects.toThrow('exceeded 1 MiB')
    expect(reads).toBeLessThan(8)
    expect(cancel).toHaveBeenCalledOnce()
  })
  it('skips rewards and votes for a verified empty wallet', async () => {
    setup(false)
    expect(await getWrappedGovernance([wallet], start, end)).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('keeps voting and holdings when historical earnings cannot be verified', async () => {
    setup(true)
    rpc.simulateContract.mockRejectedValue(new Error('archive unavailable'))
    const data = await getWrappedGovernance([wallet], start, end)
    expect(data?.rewards).toBeNull()
    expect(data?.ballots).toHaveLength(1)
  })
})
