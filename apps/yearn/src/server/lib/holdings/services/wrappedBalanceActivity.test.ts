import { expect, it } from 'vitest'
import type { VaultMetadata } from '../types'
import { summarizeBalanceActivity } from './wrappedBalanceActivity'

it('keeps swaps separate from deposits and nets transfer legs per share token', () => {
  const base = {
    chainId: 1,
    vaultAddress: '0x123',
    timestamp: 1787674655,
    transferDirection: null,
    inputAsset: null,
    outputAsset: null,
    assets: 0n,
    shares: 0n
  } as const
  const metadata: VaultMetadata = {
    chainId: 1,
    address: base.vaultAddress,
    symbol: 'yvUSD',
    decimals: 6,
    version: 'v3',
    category: 'stable',
    token: { address: '0x321', symbol: 'USDC', decimals: 6 }
  }
  const result = summarizeBalanceActivity(
    [
      { ...base, action: 'deposit', assets: 5500000n },
      { ...base, action: 'deposit', assets: 2000000n },
      { ...base, action: 'withdraw', assets: 1500000n },
      { ...base, action: 'swap' },
      { ...base, action: 'swap' },
      { ...base, action: 'transfer', transferDirection: 'in', shares: 38387812n },
      { ...base, action: 'transfer', transferDirection: 'out', shares: 23987586133n },
      { ...base, chainId: 10, action: 'transfer', transferDirection: 'in', shares: 2000n }
    ],
    new Map([['1:0x123', metadata]])
  )
  expect(result).toEqual([
    {
      date: '2026-08-25',
      deposits: 2,
      withdrawals: 1,
      swaps: 2,
      transfersIn: 2,
      transfersOut: 1,
      assetFlows: [
        { action: 'deposit', chainId: 1, address: '0x321', symbol: 'USDC', amount: 7.5 },
        { action: 'withdraw', chainId: 1, address: '0x321', symbol: 'USDC', amount: 1.5 }
      ],
      netTransfers: [
        { chainId: 1, address: '0x123', symbol: 'yvUSD', amount: -23949.198321 },
        { chainId: 10, address: '0x123', symbol: '0x123', amount: null }
      ]
    }
  ])
})
