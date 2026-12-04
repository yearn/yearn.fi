import { getVaultEndorsementCalls, useOnchainVaultEndorsement } from '@pages/vaults/hooks/useOnchainVaultEndorsement'
import { describe, expect, it, vi } from 'vitest'

const { readContracts } = vi.hoisted(() => ({ readContracts: vi.fn() }))
vi.mock('wagmi', () => ({ useReadContracts: readContracts }))

const address = '0x1111111111111111111111111111111111111111'

describe('on-chain vault endorsement', () => {
  it('only queries registries configured for the selected network and exact address', () => {
    const calls = getVaultEndorsementCalls(10, address)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ chainId: 10, functionName: 'isVaultEndorsed', args: [address] })
    expect(getVaultEndorsementCalls(999, address)).toEqual([])
    expect(getVaultEndorsementCalls(1, 'invalid')).toEqual([])
  })

  it('requires a successful read with a positive registry result', () => {
    readContracts.mockReturnValue({ data: undefined })
    expect(useOnchainVaultEndorsement(1, address)).toBe(false)
    readContracts.mockReturnValue({ data: [{ status: 'failure' }, { status: 'success', result: false }] })
    expect(useOnchainVaultEndorsement(1, address)).toBe(false)
    readContracts.mockReturnValue({ data: [{ status: 'success', result: true }] })
    expect(useOnchainVaultEndorsement(1, address)).toBe(true)
  })
})
