import { describe, expect, it, vi } from 'vitest'
import type { TPositionTimelineIndex } from '@/server/lib/holdings/services/holdings'
import * as annual from '@/server/lib/holdings/services/pnlSimple'
import * as pricesSource from '@/server/lib/holdings/services/prices'
import * as settled from '@/server/lib/holdings/services/settledHoldingsContext'
import {
  getWrappedEarnings,
  getWrappedVaultResults,
  heldPpsPerformance
} from '@/server/lib/holdings/services/wrappedVaultResults'

const start = Date.UTC(2026, 0, 1) / 1_000
const day = 86_400
const sampleTimes = Array.from({ length: 7 }, (_, offset) => start - 1 + offset * day)
const vault = {
  chainId: 1,
  address: '0x1111111111111111111111111111111111111111',
  label: 'USDC',
  isComplete: true,
  heldDays: 4,
  longestStreakDays: 2,
  stillHolding: true
}
const index: TPositionTimelineIndex = new Map([
  [`1:${vault.address}`, { timestamps: [start - day, sampleTimes[2]!, sampleTimes[5]!], balances: [10n, 0n, 10n] }]
])
const prices = new Map(sampleTimes.map((time, index) => [time, [2, 2.1, 2.2, 5, 7, 8, 8.8][index]!]))

describe('Wrapped vault PPS', () => {
  it('compounds held intervals and leaves gaps when the position was closed', () => {
    const performance = heldPpsPerformance(vault, index, sampleTimes, (time) => prices.get(time) ?? null)
    expect(performance?.pct).toBeCloseTo(21)
    expect(performance?.points.slice(3, 5).map(({ value }) => value)).toEqual([null, null])
    expect(performance?.points[0]?.value).toBe(100)
  })

  it('requires a PPS observation at the start of the holding period', () => {
    expect(
      heldPpsPerformance(vault, index, sampleTimes, (time) =>
        time === sampleTimes[0] ? null : (prices.get(time) ?? null)
      )
    ).toBeNull()
  })
})

it('values frozen realized gains at exit and open gains at each chart date without fetching', async () => {
  const wallet = '0x2222222222222222222222222222222222222222'
  const asset = '0x3333333333333333333333333333333333333333'
  const key = '1:' + vault.address
  const exit = start + 3600
  const [opening, first, end] = sampleTimes as [number, number, number]
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Frozen earnings should not fetch'))
  const input: Parameters<typeof getWrappedEarnings>[0] = {
    userAddress: wallet,
    vaults: [vault],
    index: new Map([[key, { timestamps: [opening, exit], balances: [10n, 6n] }]]),
    metadata: new Map([
      [
        key,
        {
          chainId: 1,
          address: vault.address,
          decimals: 0,
          token: { address: asset, decimals: 0, symbol: 'USDC' },
          version: 'v3',
          category: 'stable'
        }
      ]
    ]),
    ppsData: new Map([
      [
        key,
        new Map([
          [opening, 1],
          [start, 1.5],
          [start + day, 2]
        ])
      ]
    ]),
    frozenPrices: new Map([
      [
        'ethereum:' + asset,
        new Map([
          [first, 3],
          [end, 4]
        ])
      ]
    ]),
    events: [
      {
        id: 'exit',
        kind: 'withdrawal',
        chainId: 1,
        vaultAddress: vault.address,
        familyVaultAddress: vault.address,
        isStakingVault: false,
        blockNumber: 1,
        blockTimestamp: exit,
        logIndex: 0,
        transactionHash: 'exit',
        transactionFrom: wallet,
        owner: wallet,
        sender: wallet,
        shares: 4n,
        assets: 6n,
        scopes: { address: true, tx: true }
      }
    ],
    timestamps: [first, end],
    start,
    end
  }
  try {
    const earnings = await getWrappedEarnings(input)
    expect(earnings.totalUsd).toBe(30)
    expect(earnings.covered).toBe(1)
    expect(earnings.history?.vaults[0]?.values).toEqual([0, 15, 30])
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

it('ranks the eligible bundle vaults and passes the members to the earnings ledger', async () => {
  const [opening, first, end] = sampleTimes as [number, number, number]
  const bundle = 'bundle-growth:v1:' + 'a'.repeat(64)
  const bundleMembers = new Set(['0x' + 'b'.repeat(40), '0x' + 'c'.repeat(40)])
  const asset = '0x' + 'd'.repeat(40)
  const runnerUp = { ...vault, label: 'First vault' }
  const winner = { ...vault, address: '0x' + '2'.repeat(40), label: 'Second vault' }
  const excluded = { ...vault, address: '0x' + '3'.repeat(40), label: 'Incomplete vault', isComplete: false }
  const key = ({ chainId, address }: Pick<typeof vault, 'chainId' | 'address'>) => `${chainId}:${address}`
  const candidates = [runnerUp, winner, excluded]
  const context: settled.TSettledAddressScopedContext = {
    address: bundle,
    latestSettledDayTimestamp: end,
    maxTimestamp: end,
    events: { deposits: [], withdrawals: [], transfers: [] },
    timeline: [],
    hasActivity: true,
    rawEvents: [],
    rawVaultIdentifiers: [],
    vaultMetadata: new Map(
      candidates.map(({ chainId, address }) => [
        key({ chainId, address }),
        {
          chainId,
          address,
          decimals: 0,
          token: { address: asset, decimals: 0, symbol: 'USD' },
          version: 'v3',
          category: 'stable'
        }
      ])
    ),
    metadataFetchFailedVaults: 0
  }
  const ppsData = new Map([
    [
      key(runnerUp),
      new Map([
        [opening, 1],
        [first, 1.25],
        [end, 1.5]
      ])
    ],
    [
      key(winner),
      new Map([
        [opening, 2],
        [first, 3],
        [end, 4]
      ])
    ]
  ])
  const ppsSource = vi.spyOn(settled, 'getSettledPpsContext').mockResolvedValue({
    ...context,
    selectedEvents: [],
    selectedVaultIdentifiers: [],
    ppsIdentifiers: [],
    ppsData
  })
  const priceSource = vi.spyOn(pricesSource, 'fetchHistoricalPricesForTokenTimestamps').mockResolvedValue(
    new Map([
      [
        'ethereum:' + asset,
        new Map([
          [first, 1],
          [end, 1]
        ])
      ]
    ])
  )
  const ledger = vi.spyOn(annual, 'getAnnualVaultEarnings')
  try {
    const result = await getWrappedVaultResults({
      context,
      index: new Map([
        [key(runnerUp), { timestamps: [opening], balances: [10n] }],
        [key(winner), { timestamps: [opening], balances: [8n] }]
      ]),
      vaults: candidates,
      events: [],
      bundleMembers,
      start,
      end,
      timestamps: [first, end],
      balances: Promise.resolve(undefined)
    })
    const excludedVault = { chainId: excluded.chainId, address: excluded.address, label: excluded.label }
    expect(result.vaultCount).toBe(3)
    expect(result.pps).toMatchObject({
      covered: 2,
      excluded: [excludedVault],
      winner: { address: winner.address, pct: 100 }
    })
    expect(result.earnings).toMatchObject({
      covered: 2,
      excluded: [excludedVault],
      totalUsd: 21,
      winner: { address: winner.address, usd: 16 }
    })
    expect(ledger).toHaveBeenCalledWith(expect.objectContaining({ userAddress: bundle, bundleMembers }))
  } finally {
    ledger.mockRestore()
    priceSource.mockRestore()
    ppsSource.mockRestore()
  }
})
