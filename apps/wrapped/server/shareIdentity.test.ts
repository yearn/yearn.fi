import { verifyShareEnsName } from '@wrapped/server/shareIdentity'
import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import { expect, it, vi } from 'vitest'

vi.mock('@yearn/wallet-ui/ens', () => ({ resolveEnsAddress: vi.fn() }))

const wallet = '0x' + 'a'.repeat(40)
const other = '0x' + 'b'.repeat(40)
const name = 'sample.eth'

it.each([
  { resolved: wallet, verified: true },
  { resolved: other, verified: false },
  { resolved: null, verified: false }
])(
  'checks the forward address on Ethereum without allowing off-chain lookups ($verified)',
  async ({ resolved, verified }) => {
    vi.mocked(resolveEnsAddress).mockResolvedValueOnce({ name, address: resolved as `0x${string}` | null })
    await expect(verifyShareEnsName(name, wallet, new AbortController().signal)).resolves.toBe(verified)
    expect(resolveEnsAddress).toHaveBeenLastCalledWith(
      expect.objectContaining({ ccipRead: false, chain: expect.objectContaining({ id: 1 }) }),
      name
    )
  }
)
