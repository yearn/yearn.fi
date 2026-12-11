import { buildPortfolioGrowthContributionChart } from '@yearn/wrapped-contract/growth-contributions'
import * as viem from 'viem'
import { describe, expect, it, vi } from 'vitest'
import type { VaultMetadata } from '../types'
import type { TransactionActivityEvents } from './graphql'
import { mergeAddressScopedRawPnlEventsWithTransactionActivity, projectBundleGrowthEvents } from './pnlEvents'
import { toVaultKey } from './pnlShared'
import {
  buildExitPriceRequests,
  buildProtocolReturnFamilyHistorySeries,
  buildProtocolReturnHistorySeries,
  buildProtocolReturnHistoryWithFamilies,
  buildProtocolReturnLedgers,
  buildReceiptPriceRequests,
  getAnnualVaultEarnings,
  type HoldingsPnLSimpleVault,
  materializeProtocolReturnVaults
} from './pnlSimple'
import type { TRawPnlEvent } from './pnlTypes'
import * as prices from './prices'

vi.mock('./graphql', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./graphql')>()),
  fetchActivityEventsByTransactionHashes: vi.fn(async () => ({ deposits: [], withdrawals: [], transfers: [] }))
}))

vi.mock('viem', async (importOriginal) => {
  const original = await importOriginal<typeof import('viem')>()
  return { ...original, formatUnits: vi.fn(original.formatUnits) }
})

const USER = '0x1111111111111111111111111111111111111111'
const OTHER = '0x2222222222222222222222222222222222222222'
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const VAULT = '0x3333333333333333333333333333333333333333'
const ASSET = '0x4444444444444444444444444444444444444444'
const VAULT_KEY = toVaultKey(1, VAULT)
const ASSET_PRICE_KEY = `ethereum:${ASSET}`
const ONE = 10n ** 18n
const YVUSD_UNDERLYING = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
const YVUSD_UNLOCKED = '0x696d02db93291651ed510704c9b286841d506987'
const YVUSD_LOCKED = '0xaaafea48472f77563961cdb53291dedfb46f9040'
const YVUSD_UNLOCKED_KEY = toVaultKey(1, YVUSD_UNLOCKED)
const YVUSD_LOCKED_KEY = toVaultKey(1, YVUSD_LOCKED)
const YVUSD_ONE = 10n ** 6n
const NESTED_OUTER_VAULT = '0x5555555555555555555555555555555555555555'
const NESTED_MIDDLE_VAULT = '0x6666666666666666666666666666666666666666'
const NESTED_INNER_VAULT = '0x7777777777777777777777777777777777777777'
const NESTED_TERMINAL_ASSET = '0x8888888888888888888888888888888888888888'
const NESTED_OUTER_KEY = toVaultKey(1, NESTED_OUTER_VAULT)
const NESTED_MIDDLE_KEY = toVaultKey(1, NESTED_MIDDLE_VAULT)
const NESTED_INNER_KEY = toVaultKey(1, NESTED_INNER_VAULT)
const NESTED_TERMINAL_PRICE_KEY = `ethereum:${NESTED_TERMINAL_ASSET}`

const metadata = new Map<string, VaultMetadata>([
  [
    VAULT_KEY,
    {
      address: VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: ASSET,
        symbol: 'TST',
        decimals: 18
      },
      decimals: 18
    }
  ]
])

const nestedMetadata = new Map<string, VaultMetadata>([
  [
    NESTED_OUTER_KEY,
    {
      address: NESTED_OUTER_VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: NESTED_MIDDLE_VAULT,
        symbol: 'nMID',
        decimals: 18
      },
      decimals: 18
    }
  ],
  [
    NESTED_MIDDLE_KEY,
    {
      address: NESTED_MIDDLE_VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: NESTED_INNER_VAULT,
        symbol: 'nIN',
        decimals: 18
      },
      decimals: 18
    }
  ],
  [
    NESTED_INNER_KEY,
    {
      address: NESTED_INNER_VAULT,
      chainId: 1,
      version: 'v3',
      category: 'stable',
      token: {
        address: NESTED_TERMINAL_ASSET,
        symbol: 'ROOT',
        decimals: 18
      },
      decimals: 18
    }
  ]
])

function buildNestedPpsData(middlePpsAtExit = 4): Map<string, Map<number, number>> {
  return new Map([
    [
      NESTED_OUTER_KEY,
      new Map([
        [100, 2],
        [200, 2],
        [300, 2.5]
      ])
    ],
    [
      NESTED_MIDDLE_KEY,
      new Map([
        [100, 3],
        [200, middlePpsAtExit],
        [300, 4]
      ])
    ],
    [
      NESTED_INNER_KEY,
      new Map([
        [100, 5],
        [200, 6],
        [300, 6]
      ])
    ]
  ])
}

function baseEvent(overrides: Partial<TRawPnlEvent>): TRawPnlEvent {
  const id = overrides.id ?? 'event'
  return {
    kind: 'transfer',
    id,
    chainId: 1,
    vaultAddress: VAULT,
    familyVaultAddress: VAULT,
    isStakingVault: false,
    blockNumber: 1,
    blockTimestamp: 100,
    logIndex: 0,
    transactionHash: `0x${id}`,
    transactionFrom: USER,
    sender: OTHER,
    receiver: USER,
    shares: 100n * ONE,
    scopes: {
      address: true,
      tx: false
    },
    ...overrides
  } as TRawPnlEvent
}

describe('Wrapped annual vault earnings', () => {
  it('excludes prior gains and principal and values yield at exit and closing asset prices', async () => {
    const start = Date.UTC(2026, 0, 1) / 1000
    const end = start + 4 * 86400 - 1
    const exit = start + 86400
    const secondVault = '0x9999999999999999999999999999999999999999'
    const secondKey = toVaultKey(1, secondVault)
    const snapshots = [start + 86400 - 1, start + 2 * 86400 - 1, start + 3 * 86400 - 1]
    const events = [
      baseEvent({
        id: 'deposit',
        kind: 'deposit',
        blockTimestamp: start,
        receiver: USER,
        shares: 10n * ONE,
        assets: 20n * ONE
      }),
      baseEvent({
        id: 'withdraw',
        kind: 'withdrawal',
        blockTimestamp: exit,
        owner: USER,
        sender: USER,
        shares: 5n * ONE,
        assets: 15n * ONE
      })
    ]
    const historicalPrices = vi
      .spyOn(prices, 'fetchHistoricalPricesForTokenTimestamps')
      .mockResolvedValueOnce(
        new Map([
          [
            ASSET_PRICE_KEY,
            new Map([
              [exit, 2],
              [end, 3]
            ])
          ]
        ])
      )
      .mockResolvedValueOnce(new Map([[ASSET_PRICE_KEY, new Map([[snapshots[1]!, 2]])]]))
      .mockResolvedValueOnce(new Map([[ASSET_PRICE_KEY, new Map([[end, 3]])]]))
    const inputs = {
      userAddress: USER,
      events,
      metadata: new Map([...metadata, [secondKey, { ...metadata.get(VAULT_KEY)!, address: secondVault }]]),
      start,
      end,
      timestamps: [...snapshots, end],
      index: new Map([
        [VAULT_KEY, { timestamps: [start - 1, start, exit], balances: [10n * ONE, 20n * ONE, 15n * ONE] }],
        [secondKey, { timestamps: [start - 1], balances: [10n * ONE] }]
      ]),
      positions: [
        { chainId: 1, address: VAULT, openingShares: 10n * ONE, closingShares: 15n * ONE },
        { chainId: 1, address: secondVault, openingShares: 10n * ONE, closingShares: 10n * ONE }
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [start - 86400, 1],
            [start - 1, 2],
            [exit, 3],
            [end, 4]
          ])
        ],
        [
          secondKey,
          new Map([
            [start - 1, 2],
            [exit, 1.5],
            [end, 1.5]
          ])
        ]
      ])
    }
    try {
      // 5 underlying earned on the closed shares and 30 on the remaining shares.
      const earnings = await getAnnualVaultEarnings(inputs)
      expect(earnings.totals.get(VAULT_KEY)).toBe(100)
      expect(earnings.history.vaults[0]?.values).toEqual([0, 0, 40, null, 100])
      expect(earnings.history.vaults[1]?.values).toEqual([0, 0, -10, null, -15])
      expect(earnings.totals.get(secondKey)).toBe(-15)
      expect((await getAnnualVaultEarnings(inputs)).totals.get(VAULT_KEY)).toBeNull()

      // Missing cutoff prices must not erase earlier observed earnings.
      historicalPrices
        .mockResolvedValueOnce(new Map([[ASSET_PRICE_KEY, new Map([[exit, 2]])]]))
        .mockResolvedValueOnce(new Map([[ASSET_PRICE_KEY, new Map([[snapshots[1]!, 2]])]]))
      const missingClose = await getAnnualVaultEarnings(inputs)
      expect(missingClose.totals.get(VAULT_KEY)).toBeNull()
      expect(missingClose.history.vaults.map(({ values }) => values)).toEqual([
        [0, 0, 40, null, null],
        [0, 0, -10, null, null]
      ])
    } finally {
      historicalPrices.mockRestore()
    }
  })
})

function materializeVault(args: {
  events: TRawPnlEvent[]
  ppsData: Map<string, Map<number, number>>
  priceData: Map<string, Map<number, number>>
  currentTimestamp?: number
  vaultMetadata?: Map<string, VaultMetadata>
}): HoldingsPnLSimpleVault {
  const currentTimestamp = args.currentTimestamp ?? 300
  const vaultMetadata = args.vaultMetadata ?? metadata
  const ledgers = buildProtocolReturnLedgers({
    events: args.events,
    userAddress: USER,
    metadata: vaultMetadata,
    ppsData: args.ppsData,
    priceData: args.priceData,
    currentTimestamp
  })
  return materializeProtocolReturnVaults({
    ledgers,
    metadata: vaultMetadata,
    ppsData: args.ppsData,
    currentTimestamp
  })[0]!
}

describe('pnl simple protocol return', () => {
  it('keeps the original basis and growth index when bundle members transfer shares to one another', () => {
    const identity = 'bundle-growth:test'
    const members = new Set([USER, OTHER])
    const deposit = baseEvent({ kind: 'deposit', id: 'deposit', owner: USER, assets: 100n * ONE })
    const internal = baseEvent({ id: 'internal', sender: USER, receiver: OTHER, blockTimestamp: 200 })
    const withdrawal = baseEvent({
      kind: 'withdrawal',
      id: 'withdrawal',
      owner: OTHER,
      blockTimestamp: 300,
      shares: 50n * ONE,
      assets: 75n * ONE
    })
    const events = projectBundleGrowthEvents([deposit, internal, withdrawal], members, identity)
    const args = {
      userAddress: identity,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.25],
            [300, 1.5],
            [400, 1.6]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [300, 1]
          ])
        ]
      ]),
      timestamps: [100, 200, 300, 400]
    }
    const history = buildProtocolReturnHistorySeries({ ...args, events })
    const withoutTransfer = buildProtocolReturnHistorySeries({
      ...args,
      events: projectBundleGrowthEvents([deposit, withdrawal], members, identity)
    })

    expect(events.map(({ id }) => id)).toEqual(['deposit', 'withdrawal'])
    expect(history).toEqual(withoutTransfer)
    expect(history.at(-1)?.growthWeightUsd).toBeCloseTo(55)
    expect(history.at(-1)?.growthIndex).toBeCloseTo(160)
  })

  it('keeps unrelated receipts and exits from different bundle wallets in the same transaction', () => {
    const identity = 'bundle-growth:test'
    const members = new Set([USER, OTHER])
    const deposit = baseEvent({ kind: 'deposit', id: 'deposit', owner: USER, assets: 100n * ONE })
    const transfer = baseEvent({
      id: 'receipt',
      transactionHash: '0xshared',
      sender: ASSET,
      receiver: OTHER,
      blockTimestamp: 200,
      logIndex: 1,
      shares: 50n * ONE
    })
    const withdrawal = baseEvent({
      kind: 'withdrawal',
      id: 'withdrawal',
      transactionHash: '0xshared',
      owner: USER,
      blockTimestamp: 200,
      logIndex: 2,
      shares: 50n * ONE,
      assets: 75n * ONE
    })
    const args = {
      userAddress: identity,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.5],
            [300, 2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 1]
          ])
        ]
      ]),
      timestamps: [100, 200, 300]
    }
    const history = buildProtocolReturnHistorySeries({
      ...args,
      events: projectBundleGrowthEvents([deposit, transfer, withdrawal], members, identity)
    })
    const separateTransactions = buildProtocolReturnHistorySeries({
      ...args,
      events: projectBundleGrowthEvents(
        [deposit, transfer, { ...withdrawal, transactionHash: '0xseparate' }],
        members,
        identity
      )
    })
    expect(history).toEqual(separateTransactions)
  })

  it.each([
    {
      wallet: '0x0893 crvUSD',
      seconds: 48,
      shares: 428677661427844978567n,
      pps: 1.1086317771071763,
      withdrawn: 475093944931396687731n
    },
    {
      wallet: '0x247c USDaf',
      seconds: 60,
      shares: 200000n * ONE,
      pps: 1.029413735047802,
      withdrawn: 205868372846986582346156n
    },
    { wallet: 'short profitable holding', seconds: 48, shares: 100n * ONE, pps: 1, withdrawn: 101n * ONE }
  ])('uses one daily PPS mark for a same-day $wallet receipt and exit', (fixture) => {
    const day = 86_400
    const receiptTimestamp = day + 100
    const exitTimestamp = receiptTimestamp + fixture.seconds
    const events = [
      baseEvent({ kind: 'transfer', id: 'prior-receipt', blockTimestamp: 100, shares: ONE }),
      baseEvent({ kind: 'withdrawal', id: 'prior-exit', blockTimestamp: 200, shares: ONE, assets: ONE, owner: USER }),
      baseEvent({ kind: 'transfer', id: 'receipt', blockTimestamp: receiptTimestamp, shares: fixture.shares }),
      baseEvent({
        kind: 'withdrawal',
        id: 'exit',
        blockTimestamp: exitTimestamp,
        shares: fixture.shares,
        assets: fixture.withdrawn,
        owner: USER
      })
    ]
    const inputs = {
      events,
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [0, 1],
            [day, fixture.pps]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([[0, 2]])
    }
    const history = buildProtocolReturnHistorySeries({ ...inputs, timestamps: [day - 1, 2 * day - 1, 3 * day - 1] })
    const sampled = buildProtocolReturnHistorySeries({
      ...inputs,
      timestamps: [day - 1, receiptTimestamp, exitTimestamp, 2 * day - 1, 3 * day - 1]
    })
    expect(history[0]?.growthIndex).toBe(100)
    expect(history[1]?.growthIndex).toBe(100)
    expect(history[2]?.growthIndex).toBe(100)
    expect(history[1]?.growthWeightUsd).toBe(0)
    expect(history[1]?.growthWeightEth).toBe(0)
    expect(sampled.at(-1)?.growthIndex).toBe(100)
    const tail = buildProtocolReturnHistorySeries({
      ...inputs,
      timestamps: [2 * day - 1, 3 * day - 1],
      growthIndexSeed: { timestamp: 2 * day - 1, growthIndex: history[1]!.growthIndex }
    })
    expect(tail.at(-1)?.growthIndex).toBe(100)

    const realizedVault = materializeVault({
      events,
      ppsData: inputs.ppsData,
      priceData: inputs.priceData,
      currentTimestamp: 3 * day - 1
    })
    const transactionGrowth =
      Number(fixture.withdrawn) / Number(ONE) - (Number(fixture.shares) / Number(ONE)) * fixture.pps
    expect(realizedVault.growthWeightUsd).toBeCloseTo(transactionGrowth)
  })

  it('does not treat same-day exit slippage as daily PPS growth before reinvesting', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({ kind: 'transfer', id: 'receipt', blockTimestamp: 100 }),
        baseEvent({
          kind: 'withdrawal',
          id: 'exit',
          blockTimestamp: 200,
          transactionHash: '0xreinvest',
          logIndex: 0,
          shares: 100n * ONE,
          assets: 99n * ONE,
          owner: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'reinvest',
          blockTimestamp: 200,
          transactionHash: '0xreinvest',
          logIndex: 1,
          shares: 99n * ONE,
          assets: 99n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([[VAULT_KEY, new Map([[0, 1]])]]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      timestamps: [100, 300]
    })
    expect(history[1]?.growthWeightUsd).toBe(0)
    expect(history[1]?.growthIndex).toBe(100)
  })

  it('excludes a PPS gap from every growth metric instead of recording a loss and recovery', () => {
    const inputs = {
      events: [baseEvent({ kind: 'transfer', id: 'receipt', blockTimestamp: 100 })],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, Number.NaN],
            [300, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([[0, 2]])
    }
    const history = buildProtocolReturnHistorySeries({ ...inputs, timestamps: [100, 200, 300] })
    expect(history.map((point) => point.growthIndex)).toEqual([null, null, null])
    expect(history.map((point) => point.growthWeightUsd)).toEqual([null, null, null])
    expect(history.map((point) => point.growthWeightEth)).toEqual([null, null, null])
    expect(history.map((point) => point.protocolReturnPct)).toEqual([null, null, null])
    expect(history.map((point) => point.annualizedProtocolReturnPct)).toEqual([null, null, null])
    const unavailableVault = materializeProtocolReturnVaults({
      ...inputs,
      ledgers: buildProtocolReturnLedgers({ ...inputs, currentTimestamp: 200 }),
      currentTimestamp: 200
    })[0]!
    expect(unavailableVault).toMatchObject({
      currentUnderlying: null,
      growthUnderlying: null,
      growthWeightUsd: null,
      growthWeightEth: null
    })
    const tail = buildProtocolReturnHistorySeries({
      ...inputs,
      timestamps: [300, 400],
      growthIndexSeed: { timestamp: 300, growthIndex: null }
    })
    expect(tail.map((point) => point.growthIndex)).toEqual([null, null])
    expect(tail.map((point) => point.growthWeightUsd)).toEqual([expect.closeTo(10), expect.closeTo(10)])
    expect(tail.map((point) => point.growthWeightEth)).toEqual([expect.closeTo(5), expect.closeTo(5)])
  })

  it('does not repeat history valuations after discovering a PPS gap', () => {
    const formatUnits = vi.mocked(viem.formatUnits)
    formatUnits.mockClear()
    const buildHistory = (middlePps: number) =>
      buildProtocolReturnHistorySeries({
        events: [baseEvent({ id: 'receipt', blockTimestamp: 100 })],
        userAddress: USER,
        metadata,
        ppsData: new Map([
          [
            VAULT_KEY,
            new Map([
              [100, 1],
              [200, middlePps],
              [300, 1.1]
            ])
          ]
        ]),
        priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
        ethPriceData: new Map([[0, 2]]),
        timestamps: [100, 200, 300]
      })
    try {
      buildHistory(1.05)
      const completeValuations = formatUnits.mock.calls.length
      formatUnits.mockClear()
      const incompleteHistory = buildHistory(Number.NaN)
      expect(incompleteHistory.map((point) => point.growthWeightUsd)).toEqual([null, null, null])
      expect(formatUnits.mock.calls.length).toBe(completeValuations)
    } finally {
      formatUnits.mockRestore()
    }
  })

  it.each([
    { layer: 'outer', gapKey: NESTED_OUTER_KEY },
    { layer: 'intermediate', gapKey: NESTED_MIDDLE_KEY }
  ])("excludes an $layer PPS gap at another vault's flow between chart dates", ({ gapKey }) => {
    const day = 86_400
    const inputs = {
      events: [
        baseEvent({ id: 'good-receipt', blockTimestamp: 100 }),
        baseEvent({
          id: 'nested-receipt',
          blockTimestamp: 100,
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT
        }),
        baseEvent({ id: 'good-addition', blockTimestamp: day + 100, blockNumber: 2, shares: 10n * ONE })
      ],
      userAddress: USER,
      metadata: new Map([...metadata, ...nestedMetadata]),
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [0, 1],
            [day, 1.1],
            [2 * day, 1.2]
          ])
        ],
        ...(
          [
            [NESTED_OUTER_KEY, 2],
            [NESTED_MIDDLE_KEY, 3],
            [NESTED_INNER_KEY, 5]
          ] as const
        ).map(
          ([key, pps]) =>
            [
              key,
              new Map([
                [0, pps],
                [day, key === gapKey ? Number.NaN : pps],
                [2 * day, pps]
              ])
            ] as const
        )
      ]),
      priceData: new Map([
        [ASSET_PRICE_KEY, new Map([[0, 1]])],
        [NESTED_TERMINAL_PRICE_KEY, new Map([[0, 1]])]
      ]),
      ethPriceData: new Map([[0, 2]]),
      timestamps: [day - 1, 3 * day - 1]
    }
    const history = buildProtocolReturnHistorySeries(inputs)
    const control = buildProtocolReturnHistorySeries({
      ...inputs,
      events: inputs.events.filter((event) => event.vaultAddress === VAULT)
    })

    history.forEach((point, index) => {
      expect(point.growthIndex).toBeCloseTo(control[index]!.growthIndex!, 10)
      expect(point.growthWeightUsd).toBeCloseTo(control[index]!.growthWeightUsd!, 10)
      expect(point.growthWeightEth).toBeCloseTo(control[index]!.growthWeightEth!, 10)
    })
    expect(history.at(-1)?.growthWeightUsd).toBeCloseTo(21)
    expect(history.at(-1)?.growthIndex).toBeCloseTo(120)
  })

  it('ignores PPS gaps before receipt and while fully exited, including after re-entry', () => {
    const day = 86_400
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({ id: 'receipt', blockTimestamp: day + 100 }),
        baseEvent({
          kind: 'withdrawal',
          id: 'full-exit',
          blockTimestamp: 2 * day + 100,
          blockNumber: 2,
          owner: USER,
          assets: 110n * ONE
        }),
        baseEvent({ id: 're-entry', blockTimestamp: 4 * day + 100, blockNumber: 3 })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [0, Number.NaN],
            [day, 1],
            [2 * day, 1.1],
            [3 * day, Number.NaN],
            [4 * day, 2],
            [5 * day, 2.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([[0, 2]]),
      timestamps: [day - 1, 2 * day - 1, 3 * day - 1, 4 * day - 1, 5 * day - 1, 6 * day - 1]
    })
    expect(history.map((point) => point.growthWeightUsd)).toEqual([
      null,
      expect.closeTo(0),
      expect.closeTo(10),
      expect.closeTo(10),
      expect.closeTo(10),
      expect.closeTo(30)
    ])
    expect(history.map((point) => point.growthWeightEth)).toEqual([
      null,
      expect.closeTo(0),
      expect.closeTo(5),
      expect.closeTo(5),
      expect.closeTo(5),
      expect.closeTo(15)
    ])
    expect(history.at(-1)?.growthIndex).toBeCloseTo(121)
  })

  it.each(['zero PPS', 'missing metadata', 'missing receipt price', 'intermediate PPS gap'])(
    'keeps consistent partial growth and annualized histories when another vault has %s',
    (issue) => {
      const badVault = '0x9999999999999999999999999999999999999999'
      const badAsset = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      const badKey = toVaultKey(1, badVault)
      const events = [
        baseEvent({ kind: 'transfer', id: 'good', blockTimestamp: 100 }),
        baseEvent({
          kind: 'transfer',
          id: 'bad',
          blockTimestamp: 100,
          vaultAddress: badVault,
          familyVaultAddress: badVault,
          shares: 1000n * ONE
        })
      ]
      const inputs = {
        events,
        userAddress: USER,
        metadata: new Map([
          ...metadata,
          ...(issue === 'missing metadata'
            ? []
            : [
                [
                  badKey,
                  {
                    ...metadata.get(VAULT_KEY)!,
                    address: badVault,
                    token: { address: badAsset, symbol: 'BAD', decimals: 18 }
                  }
                ] as const
              ])
        ]),
        ppsData: new Map([
          [
            VAULT_KEY,
            new Map([
              [100, 1],
              [200, 1.1],
              [300, 1.2]
            ])
          ],
          [
            badKey,
            new Map([
              [100, issue === 'zero PPS' ? 0 : 1],
              [200, issue === 'intermediate PPS gap' || issue === 'zero PPS' ? 0 : 1.1],
              [300, 1.2]
            ])
          ]
        ]),
        priceData: new Map([
          [ASSET_PRICE_KEY, new Map([[0, 1]])],
          [`ethereum:${badAsset}`, new Map([[0, issue === 'missing receipt price' ? 0 : 1]])]
        ]),
        ethPriceData: new Map([[0, 2]]),
        timestamps: [100, 200, 300]
      }
      const history = buildProtocolReturnHistorySeries(inputs)
      const control = buildProtocolReturnHistorySeries({ ...inputs, events: events.slice(0, 1) })
      history.forEach((point, index) => {
        expect(point.growthIndex).toBeCloseTo(control[index]!.growthIndex!, 10)
        expect(point.growthWeightUsd).toBeCloseTo(control[index]!.growthWeightUsd!, 10)
        expect(point.growthWeightEth).toBeCloseTo(control[index]!.growthWeightEth!, 10)
        expect(point.protocolReturnPct).toEqual(control[index]!.protocolReturnPct)
        expect(point.annualizedProtocolReturnPct).toEqual(control[index]!.annualizedProtocolReturnPct)
      })
      expect(history.at(-1)?.growthIndex).toBeCloseTo(120)
      expect(history.at(-1)?.annualizedProtocolReturnPct).toBeGreaterThan(0)

      const selectedVaults = materializeProtocolReturnVaults({
        ...inputs,
        ledgers: buildProtocolReturnLedgers({ ...inputs, currentTimestamp: 300 }),
        currentTimestamp: 300
      })
      const familySeries = buildProtocolReturnFamilyHistorySeries({
        ...inputs,
        selectedVaults,
        portfolioPoints: history,
        excludedVaultKeys: { usd: new Set([badKey]), eth: new Set([badKey]) }
      })
      expect(
        familySeries
          .find((series) => series.vaultAddress === badVault)
          ?.dataPoints.map((point) => point.growthIndexContribution)
      ).toEqual([null, null, null])
      const excludedFamily = familySeries.find((series) => series.vaultAddress === badVault)!
      expect(excludedFamily.dataPoints.map((point) => point.growthWeightUsd)).toEqual([null, null, null])
      expect(excludedFamily.dataPoints.map((point) => point.growthWeightEth)).toEqual([null, null, null])
      expect(
        familySeries.find((series) => series.vaultAddress === VAULT)?.dataPoints.at(-1)?.growthIndexContribution
      ).toBeCloseTo(20)
    }
  )

  it.each(['withdrawal', 'transfer'] as const)(
    'keeps realized growth after a full %s without requiring current PPS or exit USD prices',
    (kind) => {
      const day = 86_400
      const inputs = {
        events: [
          baseEvent({ id: 'receipt', blockTimestamp: 100 }),
          baseEvent({
            kind,
            id: 'exit',
            blockTimestamp: day + 100,
            blockNumber: 2,
            owner: USER,
            sender: USER,
            receiver: OTHER,
            assets: 110n * ONE
          })
        ],
        userAddress: USER,
        metadata,
        ppsData: new Map([
          [
            VAULT_KEY,
            new Map([
              [0, 1],
              [day, 1.1],
              [2 * day, 0]
            ])
          ]
        ]),
        priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
        exitPriceData: new Map<string, Map<number, number>>(),
        ethPriceData: new Map([[0, 2]]),
        timestamps: [day - 1, 2 * day - 1, 3 * day - 1]
      }
      const history = buildProtocolReturnHistorySeries(inputs)
      expect(history.map((point) => point.growthWeightUsd)).toEqual([
        expect.closeTo(0),
        expect.closeTo(10),
        expect.closeTo(10)
      ])
      expect(history.map((point) => point.growthWeightEth)).toEqual([
        expect.closeTo(0),
        expect.closeTo(5),
        expect.closeTo(5)
      ])
      expect(history.map((point) => point.growthIndex)).toEqual([
        expect.closeTo(100),
        expect.closeTo(110),
        expect.closeTo(110)
      ])
      const vault = materializeProtocolReturnVaults({
        ...inputs,
        ledgers: buildProtocolReturnLedgers({ ...inputs, currentTimestamp: 3 * day - 1 }),
        currentTimestamp: 3 * day - 1
      })[0]!
      expect(vault.issues).toEqual(['missing_exit_price'])
      expect(vault.currentUnderlying).toBe(0)
      expect(vault.growthWeightUsd).toBeCloseTo(10)
      expect(vault.growthWeightEth).toBeCloseTo(5)
    }
  )

  it('keeps USD and Index available when only the receipt ETH conversion price is missing', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [baseEvent({ id: 'receipt', blockTimestamp: 100 })],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([[200, 2]]),
      timestamps: [100, 200]
    })
    expect(history.map((point) => point.growthWeightUsd)).toEqual([expect.closeTo(0), expect.closeTo(10)])
    expect(history.map((point) => point.growthIndex)).toEqual([expect.closeTo(100), expect.closeTo(110)])
    expect(history.map((point) => point.growthWeightEth)).toEqual([null, null])
  })

  it('ignores events after an explicit ledger cutoff', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'settled-deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'current-day-withdrawal',
          blockTimestamp: 301,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 500n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [300, 1.2],
            [301, 5]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })

    expect(vault.sharesFormatted).toBe(100)
    expect(vault.currentUnderlying).toBeCloseTo(120)
    expect(vault.growthUnderlying).toBeCloseTo(20)
    expect(vault.exitCount).toBe(0)
  })

  it('deduplicates receipt price fetches by underlying token and day bucket', () => {
    const requests = buildReceiptPriceRequests({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-in',
          blockTimestamp: 200,
          logIndex: 1,
          sender: OTHER,
          receiver: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-out',
          blockTimestamp: 300,
          logIndex: 2,
          sender: USER,
          receiver: OTHER
        })
      ],
      metadata,
      userAddress: USER,
      currentTimestamp: 172800
    })

    expect(requests).toEqual([
      {
        chainId: 1,
        address: ASSET,
        timestamps: [0, 86400]
      }
    ])
  })

  it('requests only UTC day-start prices for withdrawals and outward transfers', () => {
    const requests = buildExitPriceRequests({
      events: [
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: 86399,
          shares: 25n * ONE,
          assets: 25n * ONE,
          owner: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 86450,
          shares: 25n * ONE,
          assets: 25n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-out',
          blockTimestamp: 172850,
          sender: USER,
          receiver: OTHER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-in',
          blockTimestamp: 259250,
          sender: OTHER,
          receiver: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'self-transfer',
          blockTimestamp: 345650,
          sender: USER,
          receiver: USER
        })
      ],
      metadata,
      userAddress: USER
    })

    expect(requests).toEqual([
      {
        chainId: 1,
        address: ASSET,
        timestamps: [0, 172800]
      }
    ])
  })

  it('measures open deposit growth using receipt-time price as weight', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      ppsData: new Map([[VAULT_KEY, new Map([[300, 1.1]])]]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 2]])]])
    })

    expect(vault.status).toBe('ok')
    expect(vault.baselineUnderlying).toBe(100)
    expect(vault.growthUnderlying).toBeCloseTo(10)
    expect(vault.baselineWeightUsd).toBe(200)
    expect(vault.growthWeightUsd).toBeCloseTo(20)
    expect(vault.protocolReturnPct).toBeCloseTo(10)
    expect(vault.baselineExposureUnderlyingYears).toBeCloseTo(100 * (200 / (365 * 24 * 60 * 60)))
    expect(vault.annualizedProtocolReturnPct).toBeCloseTo((20 / (200 * (200 / (365 * 24 * 60 * 60)))) * 100)
  })

  it('measures realized withdrawal growth without current asset repricing', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: 200,
          logIndex: 1,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([[VAULT_KEY, new Map([[300, 1.1]])]]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 2]])]])
    })

    expect(vault.status).toBe('ok')
    expect(vault.shares).toBe('0')
    expect(vault.realizedGrowthUnderlying).toBe(10)
    expect(vault.unrealizedGrowthUnderlying).toBe(0)
    expect(vault.growthWeightUsd).toBe(20)
    expect(vault.protocolReturnPct).toBe(10)
  })

  it('annualizes using time-weighted baseline exposure for closed lots', () => {
    const secondsPerYear = 365 * 24 * 60 * 60
    const currentTimestamp = 100 + secondsPerYear
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: currentTimestamp,
          logIndex: 1,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([[VAULT_KEY, new Map([[currentTimestamp, 1.1]])]]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp
    })

    expect(vault.baselineExposureUnderlyingYears).toBeCloseTo(100)
    expect(vault.baselineExposureWeightUsdYears).toBeCloseTo(100)
    expect(vault.growthWeightUsd).toBeCloseTo(10)
    expect(vault.annualizedProtocolReturnPct).toBeCloseTo(10)
  })

  it('uses PPS for transfer-only receipts and exits', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'transfer',
          id: 'transfer-in',
          blockTimestamp: 100,
          shares: 100n * ONE,
          sender: OTHER,
          receiver: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-out',
          blockTimestamp: 200,
          logIndex: 1,
          shares: 100n * ONE,
          sender: USER,
          receiver: OTHER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 3]])]])
    })

    expect(vault.status).toBe('ok')
    expect(vault.baselineUnderlying).toBe(100)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(20)
    expect(vault.baselineWeightUsd).toBe(300)
    expect(vault.growthWeightUsd).toBeCloseTo(60)
    expect(vault.protocolReturnPct).toBeCloseTo(20)
  })

  it('keeps receipt-weighted history independent of exit and current prices', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'partial-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 40n * ONE,
          assets: 44n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 2],
            [300, 5]
          ])
        ]
      ]),
      timestamps: [100, 200, 300],
      selectedVaultKey: VAULT_KEY
    })

    expect(history.map((point) => point.growthUnderlying)).toEqual([
      expect.closeTo(0),
      expect.closeTo(10),
      expect.closeTo(16)
    ])
    expect(history.map((point) => point.growthWeightUsd)).toEqual([
      expect.closeTo(0),
      expect.closeTo(10),
      expect.closeTo(16)
    ])
  })

  it('accumulates receipt-weighted growth across multiple partial exits', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'first-partial-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 25n * ONE,
          assets: (275n * ONE) / 10n,
          owner: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'second-partial-withdrawal',
          blockTimestamp: 300,
          blockNumber: 3,
          shares: 25n * ONE,
          assets: 30n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.2],
            [400, 1.3]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 2],
            [300, 4],
            [400, 10]
          ])
        ]
      ]),
      timestamps: [100, 200, 300, 400],
      selectedVaultKey: VAULT_KEY
    })

    expect(history.map((point) => point.growthWeightUsd)).toEqual([
      expect.closeTo(0),
      expect.closeTo(10),
      expect.closeTo(17.5),
      expect.closeTo(22.5)
    ])
  })

  it('freezes receipt-weighted growth after a full transfer-out', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'transfer',
          id: 'transfer-in',
          blockTimestamp: 100,
          shares: 100n * ONE,
          sender: OTHER,
          receiver: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'transfer-out',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          sender: USER,
          receiver: OTHER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 3],
            [300, 8]
          ])
        ]
      ]),
      timestamps: [100, 200, 300],
      selectedVaultKey: VAULT_KEY
    })

    expect(history.map((point) => point.growthUnderlying)).toEqual([
      expect.closeTo(0),
      expect.closeTo(20),
      expect.closeTo(20)
    ])
    expect(history.map((point) => point.growthWeightUsd)).toEqual([
      expect.closeTo(0),
      expect.closeTo(20),
      expect.closeTo(20)
    ])
  })

  it('keeps receipt-weighted growth available when an exit price is missing', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'priced-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 25n * ONE,
          assets: (275n * ONE) / 10n,
          owner: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unpriced-withdrawal',
          blockTimestamp: 300,
          blockNumber: 3,
          shares: 25n * ONE,
          assets: 30n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.2],
            [400, 1.3]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 2],
            [400, 10]
          ])
        ]
      ]),
      timestamps: [100, 200, 300, 400],
      selectedVaultKey: VAULT_KEY
    })

    expect(history[3]?.growthUnderlying).toBeCloseTo(22.5)
    expect(history[3]?.growthWeightUsd).toBeCloseTo(22.5)
  })

  it('leaves receipt-weighted growth unavailable when prices are missing', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'unpriced-deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unpriced-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 120n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map(),
      timestamps: [100, 200, 300]
    })

    expect(history.at(-1)?.growthWeightUsd).toBeNull()
  })

  it('exposes the latest-price fallback for an unpriced transfer-out', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'unpriced-transfer-out',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          sender: USER,
          receiver: OTHER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.status).toBe('ok')
    expect(vault.issues).toContain('missing_exit_price')
    expect(vault.unpricedRealizedGrowthUnderlying).toBeCloseTo(20)
  })

  it('retains the fallback warning when unpriced realized growth chunks cancel', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unpriced-gain',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 50n * ONE,
          assets: 60n * ONE,
          owner: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unpriced-loss',
          blockTimestamp: 300,
          blockNumber: 3,
          shares: 50n * ONE,
          assets: 40n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.2],
            [300, 0.8]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.status).toBe('ok')
    expect(vault.issues).toContain('missing_exit_price')
    expect(vault.unpricedRealizedGrowthUnderlying).toBeCloseTo(0)
  })

  it('values staking wrapper deposit and withdrawal events with family PPS', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])
    const ledgers = buildProtocolReturnLedgers({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'staking-deposit',
          blockTimestamp: 100,
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'staking-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [100, 1.1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })
    const vault = materializeProtocolReturnVaults({
      ledgers,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [100, 1.1],
            [200, 1.2],
            [300, 1.2]
          ])
        ]
      ]),
      currentTimestamp: 300
    })[0]!

    expect(vault.baselineUnderlying).toBeCloseTo(110)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(10)
    expect(vault.growthWeightUsd).toBeCloseTo(10)
    expect(vault.protocolReturnPct).toBeCloseTo(9.0909090909)
  })

  it('marks staking wrapper receipt valuation partial when family PPS is missing', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])
    const ppsData = new Map([[STAKING_VAULT_KEY, new Map<number, number>()]])
    const ledgers = buildProtocolReturnLedgers({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'staking-deposit',
          blockTimestamp: 100,
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData,
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })
    const vault = materializeProtocolReturnVaults({
      ledgers,
      metadata: stakingMetadata,
      ppsData,
      currentTimestamp: 300
    })[0]!

    expect(vault.status).toBe('missing_pps')
    expect(vault.issues).toContain('missing_pps')
    expect(vault.baselineUnderlying).toBeCloseTo(100)
  })

  it('builds a daily growth series without deposit jumps in growth', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit-1',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'deposit-2',
          blockTimestamp: 200,
          logIndex: 1,
          shares: 45454545454545454545n,
          assets: 50n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [150, 1.1],
            [200, 1.1],
            [250, 1.2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [0, 1],
            [250, 3]
          ])
        ]
      ]),
      ethPriceData: new Map([
        [0, 2],
        [100, 2],
        [150, 2],
        [200, 2],
        [250, 2]
      ]),
      timestamps: [100, 150, 200, 250]
    })

    expect(history).toHaveLength(4)
    expect(history[0]).toEqual({
      date: '1970-01-01',
      timestamp: 100,
      growthWeightUsd: 0,
      growthWeightEth: 0,
      protocolReturnPct: 0,
      annualizedProtocolReturnPct: null,
      growthIndex: 100
    })
    expect(history[1]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[1]?.growthWeightEth).toBeCloseTo(5)
    expect(history[1]?.protocolReturnPct).toBeCloseTo(10)
    expect(history[1]?.annualizedProtocolReturnPct).not.toBeNull()
    expect(history[1]?.growthIndex).toBeCloseTo(110)
    expect(history[2]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[2]?.growthWeightEth).toBeCloseTo(5)
    expect(history[2]?.protocolReturnPct).toBeCloseTo(6.6666666667)
    expect(history[2]?.growthIndex).toBeCloseTo(110)
    expect(history[3]?.growthWeightUsd).toBeCloseTo(24.5454545455)
    expect(history[3]?.growthWeightEth).toBeCloseTo(12.2727272727)
    expect(history[3]?.protocolReturnPct).toBeCloseTo(16.3636363636)
    expect(history[3]?.growthIndex).toBeCloseTo(120)
  })

  it('includes current underlying and growth fields for single-vault history points', () => {
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      timestamps: [100, 200],
      selectedVaultKey: VAULT_KEY
    })

    expect(history[0]?.currentUnderlying).toBeCloseTo(100)
    expect(history[0]?.growthUnderlying).toBeCloseTo(0)
    expect(history[0]?.sharesFormatted).toBeCloseTo(100)
    expect(history[0]?.pricePerShare).toBeCloseTo(1)
    expect(history[1]?.currentUnderlying).toBeCloseTo(110)
    expect(history[1]?.growthUnderlying).toBeCloseTo(10)
    expect(history[1]?.sharesFormatted).toBeCloseTo(100)
    expect(history[1]?.pricePerShare).toBeCloseTo(1.1)
  })

  it('combines a locked yvUSD transfer-in with unlocked history in USDC-root units', () => {
    const combinedMetadata = new Map<string, VaultMetadata>([
      ...metadata,
      [
        YVUSD_UNLOCKED_KEY,
        {
          address: YVUSD_UNLOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNDERLYING,
            symbol: 'USDC',
            decimals: 6
          },
          decimals: 6
        }
      ],
      [
        YVUSD_LOCKED_KEY,
        {
          address: YVUSD_LOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNLOCKED,
            symbol: 'yvUSD',
            decimals: 6
          },
          decimals: 18
        }
      ]
    ])
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'unlocked-deposit',
          vaultAddress: YVUSD_UNLOCKED,
          familyVaultAddress: YVUSD_UNLOCKED,
          blockTimestamp: 100,
          shares: 100n * YVUSD_ONE,
          assets: 100n * YVUSD_ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'locked-transfer-in',
          vaultAddress: YVUSD_LOCKED,
          familyVaultAddress: YVUSD_LOCKED,
          blockTimestamp: 100,
          shares: 2n * ONE,
          sender: OTHER,
          receiver: USER
        })
      ],
      userAddress: USER,
      metadata: combinedMetadata,
      ppsData: new Map([
        [
          YVUSD_UNLOCKED_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ],
        [
          YVUSD_LOCKED_KEY,
          new Map([
            [100, 100],
            [200, 110]
          ])
        ]
      ]),
      priceData: new Map([[`ethereum:${YVUSD_UNDERLYING}`, new Map([[100, 1]])]]),
      timestamps: [100, 200],
      selectedVaultKeys: [YVUSD_UNLOCKED_KEY, YVUSD_LOCKED_KEY]
    })

    expect(history[0]?.currentUnderlying).toBeCloseTo(300)
    expect(history[0]?.growthUnderlying).toBeCloseTo(0)
    expect(history[1]?.currentUnderlying).toBeCloseTo(352)
    expect(history[1]?.growthUnderlying).toBeCloseTo(52)
  })

  it('publishes the available ETH total when another vault is missing receipt prices', () => {
    const MISSING_VAULT = '0x5555555555555555555555555555555555555555'
    const MISSING_ASSET = '0x6666666666666666666666666666666666666666'
    const MISSING_VAULT_KEY = toVaultKey(1, MISSING_VAULT)
    const mixedMetadata = new Map<string, VaultMetadata>([
      ...metadata.entries(),
      [
        MISSING_VAULT_KEY,
        {
          address: MISSING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: MISSING_ASSET,
            symbol: 'MISS',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])

    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'good-deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'missing-price-deposit',
          vaultAddress: MISSING_VAULT,
          familyVaultAddress: MISSING_VAULT,
          blockTimestamp: 100,
          logIndex: 1,
          transactionHash: '0xmissing-price-deposit',
          shares: 50n * ONE,
          assets: 50n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata: mixedMetadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ],
        [
          MISSING_VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([
        [0, 2],
        [100, 2],
        [200, 2]
      ]),
      timestamps: [100, 200]
    })

    expect(history[0]?.growthWeightEth).toBeCloseTo(0)
    expect(history[1]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[1]?.growthWeightEth).toBeCloseTo(5)
  })

  it('does not double count the ERC4626 mint transfer alongside a deposit event', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'transfer',
          id: 'mint-transfer',
          blockTimestamp: 100,
          transactionHash: '0xdeposit-tx',
          sender: ZERO_ADDRESS,
          receiver: USER,
          shares: 100n * ONE
        }),
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          transactionHash: '0xdeposit-tx',
          logIndex: 1,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [300, 1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.sharesFormatted).toBeCloseTo(100)
    expect(vault.baselineUnderlying).toBeCloseTo(100)
    expect(vault.receiptCount).toBe(1)
  })

  it('does not double count the ERC4626 burn transfer alongside a withdrawal event', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'burn-transfer',
          blockTimestamp: 200,
          blockNumber: 2,
          transactionHash: '0xwithdraw-tx',
          sender: USER,
          receiver: ZERO_ADDRESS,
          shares: 100n * ONE
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          transactionHash: '0xwithdraw-tx',
          logIndex: 1,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.sharesFormatted).toBeCloseTo(0)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(100)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(10)
    expect(vault.exitCount).toBe(1)
  })

  it('nets same-transaction transfer-ins that are immediately withdrawn', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'transfer',
          id: 'router-transfer-in',
          blockTimestamp: 100,
          transactionHash: '0xrouter-exit',
          sender: OTHER,
          receiver: USER,
          shares: 40n * ONE
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'router-withdrawal',
          blockTimestamp: 100,
          transactionHash: '0xrouter-exit',
          logIndex: 1,
          shares: 30n * ONE,
          assets: 30n * ONE,
          owner: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1.1],
            [300, 1.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.sharesFormatted).toBeCloseTo(10)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(0)
    expect(vault.unrealizedBaselineUnderlying).toBeCloseTo(11)
    expect(vault.growthUnderlying).toBeCloseTo(1)
    expect(vault.exitCount).toBe(0)
  })

  it('preserves accumulated growth across same-family staking unwrap transactions', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unstake-withdrawal',
          transactionHash: '0xunstake',
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'unstake-transfer-in',
          transactionHash: '0xunstake',
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: false,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 1,
          sender: STAKING_VAULT,
          receiver: USER,
          shares: 100n * ONE
        })
      ],
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [100, 1],
            [150, 1.1],
            [200, 1.1],
            [250, 1.2]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([
        [0, 2],
        [100, 2],
        [150, 2],
        [200, 2],
        [250, 2]
      ]),
      timestamps: [100, 150, 200, 250]
    })

    expect(history[1]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[1]?.growthWeightEth).toBeCloseTo(5)
    expect(history[2]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[2]?.growthWeightEth).toBeCloseTo(5)
    expect(history[3]?.growthWeightUsd).toBeCloseTo(20)
    expect(history[3]?.growthWeightEth).toBeCloseTo(10)
    expect(history[2]?.protocolReturnPct).toBeCloseTo(10)
  })

  it('uses family PPS for a staking wrapper unstake when underlying shares do not transfer back to the user', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])
    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'underlying-deposit',
          blockTimestamp: 100,
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          shares: 100n * ONE,
          assets: 125n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'stake-transfer-to-wrapper',
          transactionHash: '0xstake',
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          blockTimestamp: 120,
          blockNumber: 2,
          sender: USER,
          receiver: STAKING_VAULT,
          shares: 100n * ONE
        }),
        baseEvent({
          kind: 'deposit',
          id: 'stake-wrapper-deposit',
          transactionHash: '0xstake',
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 120,
          blockNumber: 2,
          logIndex: 1,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'unstake-wrapper-withdrawal',
          transactionHash: '0xwallet-like-unstake',
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 200,
          blockNumber: 3,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [100, 1.25],
            [120, 1.25],
            [150, 1.4],
            [200, 1.5]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      ethPriceData: new Map([
        [0, 2],
        [100, 2],
        [120, 2],
        [150, 2],
        [200, 2]
      ]),
      timestamps: [100, 150, 200]
    })

    expect(history[1]?.growthWeightUsd).toBeCloseTo(15)
    expect(history[2]?.growthWeightUsd).toBeCloseTo(25)
    expect(history[2]?.growthWeightEth).toBeCloseTo(12.5)
    expect(history[2]?.protocolReturnPct).toBeCloseTo(20)
    expect(history[2]?.growthIndex).toBeGreaterThan(100)
  })

  it('treats mixed unstake transfer-ins identically regardless of transfer order', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])

    const materializeMixedUnstake = (order: 'bonus-first' | 'unwrap-first'): HoldingsPnLSimpleVault => {
      const bonusTransfer = baseEvent({
        kind: 'transfer',
        id: `bonus-${order}`,
        transactionHash: `0xmix-${order}`,
        vaultAddress: UNDERLYING_VAULT,
        familyVaultAddress: UNDERLYING_VAULT,
        isStakingVault: false,
        blockTimestamp: 200,
        blockNumber: 2,
        logIndex: order === 'bonus-first' ? 1 : 2,
        sender: STAKING_VAULT,
        receiver: USER,
        shares: 10n * ONE
      })
      const unwrapTransfer = baseEvent({
        kind: 'transfer',
        id: `unwrap-${order}`,
        transactionHash: `0xmix-${order}`,
        vaultAddress: UNDERLYING_VAULT,
        familyVaultAddress: UNDERLYING_VAULT,
        isStakingVault: false,
        blockTimestamp: 200,
        blockNumber: 2,
        logIndex: order === 'bonus-first' ? 2 : 1,
        sender: STAKING_VAULT,
        receiver: USER,
        shares: 100n * ONE
      })

      const events = [
        baseEvent({
          kind: 'deposit',
          id: `initial-${order}`,
          blockTimestamp: 50,
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: `unstake-${order}`,
          transactionHash: `0xmix-${order}`,
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 0,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER
        }),
        ...(order === 'bonus-first' ? [bonusTransfer, unwrapTransfer] : [unwrapTransfer, bonusTransfer])
      ]

      const ppsData = new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [50, 1],
            [200, 1.1],
            [300, 1.2]
          ])
        ]
      ])
      const priceData = new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [0, 1],
            [50, 1],
            [200, 1]
          ])
        ]
      ])
      const ledgers = buildProtocolReturnLedgers({
        events,
        userAddress: USER,
        metadata: stakingMetadata,
        ppsData,
        priceData,
        currentTimestamp: 300
      })

      return materializeProtocolReturnVaults({
        ledgers,
        metadata: stakingMetadata,
        ppsData,
        currentTimestamp: 300
      })[0]!
    }

    const bonusFirst = materializeMixedUnstake('bonus-first')
    const unwrapFirst = materializeMixedUnstake('unwrap-first')

    expect(bonusFirst.sharesFormatted).toBeCloseTo(110)
    expect(unwrapFirst.sharesFormatted).toBeCloseTo(110)
    expect(bonusFirst.receiptCount).toBe(2)
    expect(unwrapFirst.receiptCount).toBe(2)
    expect(bonusFirst.baselineUnderlying).toBeCloseTo(111)
    expect(unwrapFirst.baselineUnderlying).toBeCloseTo(111)
    expect(bonusFirst.growthUnderlying).toBeCloseTo(21)
    expect(unwrapFirst.growthUnderlying).toBeCloseTo(21)
    expect(bonusFirst.protocolReturnPct).toBeCloseTo(unwrapFirst.protocolReturnPct ?? 0)
    expect(bonusFirst.growthWeightUsd).toBeCloseTo(unwrapFirst.growthWeightUsd)
  })

  it('uses tx-scoped underlying deposit assets as the basis for router-mediated staking receipts', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])

    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'router-underlying-deposit',
          transactionHash: '0xrouter-stake',
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: false,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 0,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: OTHER,
          sender: OTHER,
          scopes: {
            address: false,
            tx: true
          }
        }),
        baseEvent({
          kind: 'transfer',
          id: 'router-transfer-to-staking',
          transactionHash: '0xrouter-stake',
          vaultAddress: UNDERLYING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: false,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 1,
          sender: OTHER,
          receiver: STAKING_VAULT,
          shares: 100n * ONE,
          scopes: {
            address: false,
            tx: true
          }
        }),
        baseEvent({
          kind: 'deposit',
          id: 'user-staking-deposit',
          transactionHash: '0xrouter-stake',
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 2,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: OTHER,
          scopes: {
            address: true,
            tx: true
          }
        }),
        baseEvent({
          kind: 'transfer',
          id: 'user-staking-mint-transfer',
          transactionHash: '0xrouter-stake',
          vaultAddress: STAKING_VAULT,
          familyVaultAddress: UNDERLYING_VAULT,
          isStakingVault: true,
          blockTimestamp: 200,
          blockNumber: 2,
          logIndex: 3,
          sender: ZERO_ADDRESS,
          receiver: USER,
          shares: 100n * ONE,
          scopes: {
            address: true,
            tx: true
          }
        })
      ],
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [200, 1.1],
            [250, 1.2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [0, 1],
            [200, 1]
          ])
        ]
      ]),
      ethPriceData: new Map([
        [0, 2],
        [200, 2],
        [250, 2]
      ]),
      timestamps: [200, 250]
    })

    expect(history[0]?.growthWeightUsd).toBeCloseTo(0)
    expect(history[0]?.growthWeightEth).toBeCloseTo(0)
    expect(history[0]?.protocolReturnPct).toBeCloseTo(0)
    expect(history[0]?.growthIndex).toBeCloseTo(100)
    expect(history[1]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[1]?.growthWeightEth).toBeCloseTo(5)
    expect(history[1]?.protocolReturnPct).toBeCloseTo(9.0909090909)
    expect(history[1]?.growthIndex).toBeCloseTo(109.0909090909)
  })

  it('recovers router-mediated staking basis when tx activity is merged into address-scoped protocol-return events', () => {
    const UNDERLYING_VAULT = '0x182863131F9a4630fF9E27830d945B1413e347E8'
    const STAKING_VAULT = '0xd57aea3686d623da2dcebc87010a4f2f38ac7b15'
    const STAKING_VAULT_KEY = toVaultKey(1, UNDERLYING_VAULT)
    const stakingMetadata = new Map<string, VaultMetadata>([
      [
        STAKING_VAULT_KEY,
        {
          address: UNDERLYING_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: ASSET,
            symbol: 'TST',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])

    const addressEvents = [
      baseEvent({
        kind: 'deposit',
        id: 'user-staking-deposit',
        transactionHash: '0xrouter-stake',
        vaultAddress: STAKING_VAULT,
        familyVaultAddress: UNDERLYING_VAULT,
        isStakingVault: true,
        blockTimestamp: 200,
        blockNumber: 2,
        logIndex: 2,
        shares: 100n * ONE,
        assets: 100n * ONE,
        owner: USER,
        sender: OTHER,
        scopes: {
          address: true,
          tx: false
        }
      }),
      baseEvent({
        kind: 'transfer',
        id: 'user-staking-mint-transfer',
        transactionHash: '0xrouter-stake',
        vaultAddress: STAKING_VAULT,
        familyVaultAddress: UNDERLYING_VAULT,
        isStakingVault: true,
        blockTimestamp: 200,
        blockNumber: 2,
        logIndex: 3,
        sender: ZERO_ADDRESS,
        receiver: USER,
        shares: 100n * ONE,
        scopes: {
          address: true,
          tx: false
        }
      })
    ]
    const transactionEvents: TransactionActivityEvents = {
      deposits: [
        {
          id: 'router-underlying-deposit',
          vaultAddress: UNDERLYING_VAULT,
          chainId: 1,
          blockNumber: 2,
          blockTimestamp: 200,
          logIndex: 0,
          transactionHash: '0xrouter-stake',
          transactionFrom: OTHER,
          owner: OTHER,
          sender: OTHER,
          assets: (110n * ONE).toString(),
          shares: (100n * ONE).toString()
        }
      ],
      withdrawals: [],
      transfers: [
        {
          id: 'router-transfer-to-staking',
          vaultAddress: UNDERLYING_VAULT,
          chainId: 1,
          blockNumber: 2,
          blockTimestamp: 200,
          logIndex: 1,
          transactionHash: '0xrouter-stake',
          transactionFrom: OTHER,
          sender: OTHER,
          receiver: STAKING_VAULT,
          value: (100n * ONE).toString()
        }
      ]
    }

    const history = buildProtocolReturnHistorySeries({
      events: mergeAddressScopedRawPnlEventsWithTransactionActivity(addressEvents, transactionEvents),
      userAddress: USER,
      metadata: stakingMetadata,
      ppsData: new Map([
        [
          STAKING_VAULT_KEY,
          new Map([
            [200, 1.1],
            [250, 1.2]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [0, 1],
            [200, 1]
          ])
        ]
      ]),
      ethPriceData: new Map([
        [0, 2],
        [200, 2],
        [250, 2]
      ]),
      timestamps: [200, 250]
    })

    expect(history[0]?.growthWeightUsd).toBeCloseTo(0)
    expect(history[0]?.protocolReturnPct).toBeCloseTo(0)
    expect(history[0]?.growthIndex).toBeCloseTo(100)
    expect(history[1]?.growthWeightUsd).toBeCloseTo(10)
    expect(history[1]?.growthWeightEth).toBeCloseTo(5)
    expect(history[1]?.protocolReturnPct).toBeCloseTo(9.0909090909)
    expect(history[1]?.growthIndex).toBeCloseTo(109.0909090909)
  })

  it.each([0, 1e-12])('preserves offsetting Index contributions and chart rebasing (residual %s)', (residual) => {
    const day = 86_400
    const losingVault = NESTED_OUTER_VAULT
    const losingKey = toVaultKey(1, losingVault)
    const inputs = {
      userAddress: USER,
      events: [
        baseEvent({ id: 'winner' }),
        baseEvent({ id: 'loser', vaultAddress: losingVault, familyVaultAddress: losingVault })
      ],
      metadata: new Map([...metadata, [losingKey, { ...metadata.get(VAULT_KEY)!, address: losingVault }]]),
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [day + 100, 1.25],
            [2 * day + 100, 1.5]
          ])
        ],
        [
          losingKey,
          new Map([
            [100, 1],
            [day + 100, 0.75 + residual],
            [2 * day + 100, 0.5 + residual]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[0, 1]])]]),
      timestamps: [100, day + 100, 2 * day + 100]
    }
    const portfolioPoints = buildProtocolReturnHistorySeries(inputs)
    const selectedVaults = materializeProtocolReturnVaults({
      ...inputs,
      ledgers: buildProtocolReturnLedgers({ ...inputs, currentTimestamp: inputs.timestamps[2]! }),
      currentTimestamp: inputs.timestamps[2]!
    })
    const families = buildProtocolReturnFamilyHistorySeries({ ...inputs, selectedVaults, portfolioPoints })
    const combined = buildProtocolReturnHistoryWithFamilies({ ...inputs, selectedVaults })
    expect(combined.dataPoints).toEqual(portfolioPoints)
    expect(combined.familySeries).toEqual(families)
    expect(buildProtocolReturnHistoryWithFamilies({ ...inputs, selectedVaults: [] })).toEqual({
      ...combined,
      familySeries: []
    })
    expect(
      families.find((family) => family.vaultAddress === VAULT)!.dataPoints.map((point) => point.growthIndexContribution)
    ).toEqual([0, expect.closeTo(12.5, 8), expect.closeTo(25, 8)])
    expect(
      families
        .find((family) => family.vaultAddress === losingVault)!
        .dataPoints.map((point) => point.growthIndexContribution)
    ).toEqual([0, expect.closeTo(-12.5, 8), expect.closeTo(-25, 8)])
    portfolioPoints.forEach((point, index) => {
      expect(
        100 + families.reduce((sum, family) => sum + family.dataPoints[index]!.growthIndexContribution!, 0)
      ).toBeCloseTo(point.growthIndex!, 10)
    })

    // Exercise the same period rebasing and series selection used by Growth > Index.
    const periodStarts = [0, 1]
    periodStarts.forEach((start) => {
      const visiblePoints = portfolioPoints.slice(start)
      const scale = 100 / visiblePoints[0]!.growthIndex!
      const chart = buildPortfolioGrowthContributionChart({
        totalPoints: visiblePoints.map((point) => ({ date: point.date, value: point.growthIndex! * scale })),
        familySeries: families.map((family) => ({
          ...family,
          label: family.vaultAddress,
          dataPoints: family.dataPoints.map((point) => ({
            timestamp: point.timestamp,
            value: point.growthIndexContribution! * scale
          }))
        })),
        baseContribution: { key: 'starting_index', label: 'Starting index', value: 100 }
      })
      const named = chart.series.filter((series) => !series.isBase && !series.isOther)
      expect(named).toHaveLength(2)
      expect(named.find((series) => series.vaultAddress === VAULT)?.terminalValue).toBeCloseTo(
        start === 0 ? 25 : 12.5,
        8
      )
      expect(named.find((series) => series.vaultAddress === losingVault)?.terminalValue).toBeCloseTo(
        start === 0 ? -25 : -12.5,
        8
      )
      expect(chart.data.at(-1)?.other).toBeCloseTo(0, 10)
    })
  })

  it.each(['deposit', 'withdrawal'] as const)(
    'weights offsetting Index contributions around an intervening %s',
    (kind) => {
      const day = 86_400
      const losingVault = NESTED_OUTER_VAULT
      const losingKey = toVaultKey(1, losingVault)
      const isDeposit = kind === 'deposit'
      const inputs = {
        userAddress: USER,
        events: [
          baseEvent({ id: 'winner' }),
          baseEvent({ id: 'loser', vaultAddress: losingVault, familyVaultAddress: losingVault }),
          baseEvent({
            kind,
            id: 'flow',
            blockTimestamp: day + 100,
            blockNumber: 2,
            shares: (isDeposit ? 100n : 50n) * ONE,
            assets: isDeposit ? 125n * ONE : (625n * ONE) / 10n,
            owner: USER,
            sender: USER,
            receiver: isDeposit ? USER : OTHER
          })
        ],
        metadata: new Map([...metadata, [losingKey, { ...metadata.get(VAULT_KEY)!, address: losingVault }]]),
        ppsData: new Map([
          [
            VAULT_KEY,
            new Map([
              [0, 1],
              [day, 1.25],
              [2 * day, isDeposit ? 1.375 : 1.75]
            ])
          ],
          [
            losingKey,
            new Map([
              [0, 1],
              [day, 0.75],
              [2 * day, 0.5]
            ])
          ]
        ]),
        priceData: new Map([
          [
            ASSET_PRICE_KEY,
            new Map([
              [0, 1],
              [day, 1]
            ])
          ]
        ]),
        timestamps: [day - 1, 3 * day - 1]
      }
      const portfolioPoints = buildProtocolReturnHistorySeries(inputs)
      const selectedVaults = materializeProtocolReturnVaults({
        ...inputs,
        ledgers: buildProtocolReturnLedgers({ ...inputs, currentTimestamp: 3 * day - 1 }),
        currentTimestamp: 3 * day - 1
      })
      const families = buildProtocolReturnFamilyHistorySeries({ ...inputs, selectedVaults, portfolioPoints })
      const combined = buildProtocolReturnHistoryWithFamilies({ ...inputs, selectedVaults })
      expect(combined.dataPoints).toEqual(portfolioPoints)
      expect(combined.familySeries).toEqual(families)
      expect(buildProtocolReturnHistoryWithFamilies({ ...inputs, selectedVaults: [] })).toEqual({
        ...combined,
        familySeries: []
      })
      const expectedContribution = 12.5 + (25 * 100) / (isDeposit ? 325 : 137.5)
      expect(portfolioPoints.at(-1)?.growthIndex).toBeCloseTo(100)
      expect(
        families.find((family) => family.vaultAddress === VAULT)!.dataPoints.at(-1)?.growthIndexContribution
      ).toBeCloseTo(expectedContribution)
      expect(
        families.find((family) => family.vaultAddress === losingVault)!.dataPoints.at(-1)?.growthIndexContribution
      ).toBeCloseTo(-expectedContribution)
    }
  )

  it('builds family comparison history for selected vaults', () => {
    const ledgers = buildProtocolReturnLedgers({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 200
    })
    const selectedVault = materializeProtocolReturnVaults({
      ledgers,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      currentTimestamp: 200
    })[0]!

    const familyHistory = buildProtocolReturnFamilyHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      ethPriceData: new Map([[100, 2]]),
      timestamps: [100, 200],
      selectedVaults: [selectedVault],
      portfolioPoints: [
        {
          date: '1970-01-01',
          timestamp: 100,
          growthWeightUsd: 0,
          growthWeightEth: 0,
          protocolReturnPct: 0,
          annualizedProtocolReturnPct: 0,
          growthIndex: 100
        },
        {
          date: '1970-01-01',
          timestamp: 200,
          growthWeightUsd: 10,
          growthWeightEth: 5,
          protocolReturnPct: 10,
          annualizedProtocolReturnPct: 10,
          growthIndex: 110
        }
      ]
    })

    expect(familyHistory).toHaveLength(1)
    expect(familyHistory[0]?.vaultAddress).toBe(VAULT)
    expect(familyHistory[0]?.dataPoints[0]?.growthIndex).toBeCloseTo(100)
    expect(familyHistory[0]?.dataPoints[0]?.growthWeightEth).toBeCloseTo(0)
    expect(familyHistory[0]?.dataPoints[1]?.growthIndex).toBeCloseTo(110)
    expect(familyHistory[0]?.dataPoints[1]?.growthWeightEth).toBeCloseTo(5)
    expect(familyHistory[0]?.dataPoints.map((point) => point.growthIndexContribution)).toEqual([
      expect.closeTo(0),
      expect.closeTo(10)
    ])
  })

  it('chains family PPS returns without treating added deposits or partial withdrawals as performance', () => {
    const events = [
      baseEvent({
        kind: 'deposit',
        id: 'initial-deposit',
        blockTimestamp: 100,
        shares: 100n * ONE,
        assets: 100n * ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'deposit',
        id: 'large-added-deposit',
        blockTimestamp: 200,
        blockNumber: 2,
        shares: 1000n * ONE,
        assets: 1090n * ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'withdrawal',
        id: 'partial-withdrawal',
        blockTimestamp: 250,
        blockNumber: 3,
        shares: 500n * ONE,
        assets: 550n * ONE,
        owner: USER
      })
    ]
    const ppsData = new Map([
      [
        VAULT_KEY,
        new Map([
          [100, 1],
          [200, 1.1],
          [300, 1.2]
        ])
      ]
    ])
    const ledgers = buildProtocolReturnLedgers({
      events,
      userAddress: USER,
      metadata,
      ppsData,
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })
    const selectedVault = materializeProtocolReturnVaults({
      ledgers,
      metadata,
      ppsData,
      currentTimestamp: 300
    })[0]!

    const familyHistory = buildProtocolReturnFamilyHistorySeries({
      events,
      userAddress: USER,
      metadata,
      ppsData,
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      timestamps: [100, 200, 300],
      selectedVaults: [selectedVault]
    })

    expect(familyHistory[0]?.dataPoints.map((point) => point.growthIndex)).toEqual([
      expect.closeTo(100),
      expect.closeTo(110),
      expect.closeTo(120)
    ])
  })

  it('excludes fully exited periods and resumes the family index from a new PPS anchor on re-entry', () => {
    const events = [
      baseEvent({
        kind: 'deposit',
        id: 'first-entry',
        blockTimestamp: 100,
        shares: 100n * ONE,
        assets: 100n * ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'withdrawal',
        id: 'full-exit',
        blockTimestamp: 200,
        blockNumber: 2,
        shares: 100n * ONE,
        assets: 110n * ONE,
        owner: USER
      }),
      baseEvent({
        kind: 'deposit',
        id: 're-entry',
        blockTimestamp: 300,
        blockNumber: 3,
        shares: 100n * ONE,
        assets: 200n * ONE,
        owner: USER,
        sender: USER
      })
    ]
    const ppsData = new Map([
      [
        VAULT_KEY,
        new Map([
          [100, 1],
          [200, 1.1],
          [250, 1.5],
          [300, 2],
          [400, 2.2]
        ])
      ]
    ])
    const priceData = new Map([
      [
        ASSET_PRICE_KEY,
        new Map([
          [100, 1],
          [300, 1]
        ])
      ]
    ])
    const ledgers = buildProtocolReturnLedgers({
      events,
      userAddress: USER,
      metadata,
      ppsData,
      priceData,
      currentTimestamp: 400
    })
    const selectedVault = materializeProtocolReturnVaults({
      ledgers,
      metadata,
      ppsData,
      currentTimestamp: 400
    })[0]!

    const familyHistory = buildProtocolReturnFamilyHistorySeries({
      events,
      userAddress: USER,
      metadata,
      ppsData,
      priceData,
      timestamps: [100, 200, 250, 300, 400],
      selectedVaults: [selectedVault]
    })

    expect(familyHistory[0]?.dataPoints.map((point) => point.growthIndex)).toEqual([
      expect.closeTo(100),
      expect.closeTo(110),
      null,
      expect.closeTo(110),
      expect.closeTo(121)
    ])
  })

  it('values three nested vault layers in terminal-asset units for deposits, withdrawals, and current positions', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'three-layer-deposit',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          shares: 10n * ONE,
          assets: 20n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'three-layer-withdrawal',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 4n * ONE,
          assets: 8n * ONE,
          owner: USER
        })
      ],
      vaultMetadata: nestedMetadata,
      ppsData: buildNestedPpsData(),
      priceData: new Map([
        [
          NESTED_TERMINAL_PRICE_KEY,
          new Map([
            [100, 7],
            [200, 11],
            [300, 13]
          ])
        ]
      ])
    })

    expect(vault.status).toBe('ok')
    expect(vault.sharesFormatted).toBeCloseTo(6)
    expect(vault.pricePerShare).toBeCloseTo(60)
    expect(vault.currentUnderlying).toBeCloseTo(360)
    expect(vault.baselineUnderlying).toBeCloseTo(300)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(120)
    expect(vault.unrealizedBaselineUnderlying).toBeCloseTo(180)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(72)
    expect(vault.unrealizedGrowthUnderlying).toBeCloseTo(180)
    expect(vault.growthUnderlying).toBeCloseTo(252)
    expect(vault.realizedGrowthUsdAtExit).toBeCloseTo(792)
    expect(vault.baselineWeightUsd).toBeCloseTo(2100)
    expect(vault.growthWeightUsd).toBeCloseTo(1764)
    expect(vault.protocolReturnPct).toBeCloseTo(84)
    expect(vault.deposits).toBe(1)
    expect(vault.withdrawals).toBe(1)
    expect(vault.metadata).toMatchObject({
      symbol: 'ROOT',
      assetDecimals: 18,
      tokenAddress: NESTED_TERMINAL_ASSET
    })
  })

  it('compounds every nested PPS for transfer receipts, exits, and current valuation', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          id: 'three-layer-transfer-in',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          shares: 10n * ONE,
          sender: OTHER,
          receiver: USER
        }),
        baseEvent({
          id: 'three-layer-transfer-out',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 4n * ONE,
          sender: USER,
          receiver: OTHER
        })
      ],
      vaultMetadata: nestedMetadata,
      ppsData: buildNestedPpsData(),
      priceData: new Map([
        [
          NESTED_TERMINAL_PRICE_KEY,
          new Map([
            [100, 7],
            [200, 11],
            [300, 13]
          ])
        ]
      ])
    })

    expect(vault.status).toBe('ok')
    expect(vault.sharesFormatted).toBeCloseTo(6)
    expect(vault.pricePerShare).toBeCloseTo(60)
    expect(vault.currentUnderlying).toBeCloseTo(360)
    expect(vault.baselineUnderlying).toBeCloseTo(300)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(120)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(72)
    expect(vault.growthUnderlying).toBeCloseTo(252)
    expect(vault.realizedGrowthUsdAtExit).toBeCloseTo(792)
    expect(vault.receiptCount).toBe(1)
    expect(vault.exitCount).toBe(1)
    expect(vault.deposits).toBe(0)
    expect(vault.withdrawals).toBe(0)
    expect(vault.transfersIn).toBe(1)
    expect(vault.transfersOut).toBe(1)
  })

  it('preserves nested-vault lots when an intermediate PPS is missing', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'three-layer-deposit',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          shares: 10n * ONE,
          assets: 20n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'three-layer-withdrawal-missing-middle-pps',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 4n * ONE,
          assets: 8n * ONE,
          owner: USER
        }),
        baseEvent({
          id: 'three-layer-transfer-out-missing-middle-pps',
          vaultAddress: NESTED_OUTER_VAULT,
          familyVaultAddress: NESTED_OUTER_VAULT,
          blockTimestamp: 201,
          blockNumber: 3,
          shares: 6n * ONE,
          sender: USER,
          receiver: OTHER
        })
      ],
      vaultMetadata: nestedMetadata,
      ppsData: buildNestedPpsData(Number.NaN),
      priceData: new Map([
        [
          NESTED_TERMINAL_PRICE_KEY,
          new Map([
            [100, 7],
            [200, 11],
            [300, 13]
          ])
        ]
      ])
    })

    expect(vault.status).toBe('missing_pps')
    expect(vault.issues).toContain('missing_pps')
    expect(vault.sharesFormatted).toBeCloseTo(10)
    expect(vault.pricePerShare).toBeCloseTo(60)
    expect(vault.currentUnderlying).toBeCloseTo(600)
    expect(vault.baselineUnderlying).toBeCloseTo(300)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(0)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(0)
    expect(vault.growthUnderlying).toBeNull()
    expect(vault.exitCount).toBe(0)
    expect(vault.unmatchedExitSharesFormatted).toBeCloseTo(0)
  })

  it('accounts for open locked and unlocked yvUSD positions in USDC-root units', () => {
    const yvUsdMetadata = new Map<string, VaultMetadata>([
      [
        YVUSD_UNLOCKED_KEY,
        {
          address: YVUSD_UNLOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNDERLYING,
            symbol: 'USDC',
            decimals: 6
          },
          decimals: 6
        }
      ],
      [
        YVUSD_LOCKED_KEY,
        {
          address: YVUSD_LOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNLOCKED,
            symbol: 'yvUSD',
            decimals: 6
          },
          decimals: 6
        }
      ]
    ])
    const yvUsdPpsData = new Map([
      [
        YVUSD_UNLOCKED_KEY,
        new Map([
          [100, 1],
          [200, 1.02]
        ])
      ],
      [
        YVUSD_LOCKED_KEY,
        new Map([
          [100, 1],
          [200, 1.05]
        ])
      ]
    ])
    const yvUsdPriceData = new Map([
      [
        `ethereum:${YVUSD_UNDERLYING}`,
        new Map([
          [100, 1],
          [200, 1]
        ])
      ],
      [
        `ethereum:${YVUSD_UNLOCKED}`,
        new Map([
          [100, 1.01],
          [200, 1.02]
        ])
      ]
    ])
    const events = [
      baseEvent({
        kind: 'deposit',
        id: 'unlocked-deposit',
        vaultAddress: YVUSD_UNLOCKED,
        familyVaultAddress: YVUSD_UNLOCKED,
        shares: 100n * YVUSD_ONE,
        assets: 100n * YVUSD_ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'deposit',
        id: 'locked-deposit',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 100,
        blockNumber: 1,
        logIndex: 1,
        transactionHash: '0xlocked-deposit',
        shares: 100n * YVUSD_ONE,
        assets: 100n * YVUSD_ONE,
        owner: USER,
        sender: USER
      })
    ]
    const ledgers = buildProtocolReturnLedgers({
      events,
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData: yvUsdPpsData,
      priceData: yvUsdPriceData,
      currentTimestamp: 200
    })
    const selectedVaults = materializeProtocolReturnVaults({
      ledgers,
      metadata: yvUsdMetadata,
      ppsData: yvUsdPpsData,
      currentTimestamp: 200
    })
    const lockedVault = selectedVaults.find((vault) => vault.vaultAddress === YVUSD_LOCKED)
    const familyHistory = buildProtocolReturnFamilyHistorySeries({
      events,
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData: yvUsdPpsData,
      priceData: yvUsdPriceData,
      timestamps: [100, 200],
      selectedVaults
    })

    expect(selectedVaults).toHaveLength(2)
    expect(lockedVault?.baselineUnderlying).toBeCloseTo(100)
    expect(lockedVault?.currentUnderlying).toBeCloseTo(107.1)
    expect(lockedVault?.pricePerShare).toBeCloseTo(1.071)
    expect(lockedVault?.growthUnderlying).toBeCloseTo(7.1)
    expect(lockedVault?.baselineWeightUsd).toBeCloseTo(100)
    expect(lockedVault?.growthWeightUsd).toBeCloseTo(7.1)
    expect(lockedVault?.protocolReturnPct).toBeCloseTo(7.1)
    expect(familyHistory.map((series) => series.vaultAddress).sort()).toEqual([YVUSD_LOCKED, YVUSD_UNLOCKED].sort())
    expect(
      familyHistory.find((series) => series.vaultAddress === YVUSD_LOCKED)?.dataPoints[1]?.growthWeightUsd
    ).toBeCloseTo(7.1)
    expect(
      familyHistory.find((series) => series.vaultAddress === YVUSD_LOCKED)?.dataPoints[1]?.growthIndex
    ).toBeCloseTo(107.1)
    expect(
      familyHistory.find((series) => series.vaultAddress === YVUSD_UNLOCKED)?.dataPoints[1]?.growthWeightUsd
    ).toBeCloseTo(2)
  })

  it('does not mix direct yvUSD units into the locked root ledger when unlocked PPS is missing', () => {
    const yvUsdMetadata = new Map<string, VaultMetadata>([
      [
        YVUSD_UNLOCKED_KEY,
        {
          address: YVUSD_UNLOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNDERLYING,
            symbol: 'USDC',
            decimals: 6
          },
          decimals: 6
        }
      ],
      [
        YVUSD_LOCKED_KEY,
        {
          address: YVUSD_LOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNLOCKED,
            symbol: 'yvUSD',
            decimals: 6
          },
          decimals: 6
        }
      ]
    ])
    const ppsData = new Map([[YVUSD_LOCKED_KEY, new Map([[100, 1.05]])]])
    const ledgers = buildProtocolReturnLedgers({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'locked-deposit',
          vaultAddress: YVUSD_LOCKED,
          familyVaultAddress: YVUSD_LOCKED,
          blockTimestamp: 100,
          shares: 100n * YVUSD_ONE,
          assets: 100n * YVUSD_ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData,
      priceData: new Map([[`ethereum:${YVUSD_UNDERLYING}`, new Map([[100, 1]])]]),
      currentTimestamp: 100
    })
    const vault = materializeProtocolReturnVaults({
      ledgers,
      metadata: yvUsdMetadata,
      ppsData,
      currentTimestamp: 100
    })[0]!

    expect(vault.status).toBe('missing_pps')
    expect(vault.baselineUnderlying).toBe(0)
    expect(vault.currentUnderlying).toBeNull()
    expect(vault.growthUnderlying).toBeNull()
  })

  it('preserves a locked yvUSD lot when its withdrawal and transfer-out lack unlocked PPS', () => {
    const yvUsdMetadata = new Map<string, VaultMetadata>([
      [
        YVUSD_UNLOCKED_KEY,
        {
          address: YVUSD_UNLOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNDERLYING,
            symbol: 'USDC',
            decimals: 6
          },
          decimals: 6
        }
      ],
      [
        YVUSD_LOCKED_KEY,
        {
          address: YVUSD_LOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNLOCKED,
            symbol: 'yvUSD',
            decimals: 6
          },
          decimals: 6
        }
      ]
    ])
    const ppsData = new Map([
      [
        YVUSD_UNLOCKED_KEY,
        new Map<number, number>([
          [100, 1],
          // Model a missing inner sample after the receipt, followed by a later recovery.
          [200, Number.NaN],
          [300, 1.02]
        ])
      ],
      [
        YVUSD_LOCKED_KEY,
        new Map([
          [100, 1],
          [200, 1.05],
          [300, 1.05]
        ])
      ]
    ])
    const events = [
      baseEvent({
        kind: 'deposit',
        id: 'locked-deposit',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 100,
        shares: 100n * YVUSD_ONE,
        assets: 100n * YVUSD_ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'withdrawal',
        id: 'locked-withdrawal-missing-inner-pps',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 200,
        blockNumber: 2,
        shares: 40n * YVUSD_ONE,
        assets: 42n * YVUSD_ONE,
        owner: USER
      }),
      baseEvent({
        kind: 'transfer',
        id: 'locked-transfer-out-missing-inner-pps',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 201,
        blockNumber: 3,
        shares: 60n * YVUSD_ONE,
        sender: USER,
        receiver: OTHER
      })
    ]
    const ledgers = buildProtocolReturnLedgers({
      events,
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData,
      priceData: new Map([[`ethereum:${YVUSD_UNDERLYING}`, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })
    const vault = materializeProtocolReturnVaults({
      ledgers,
      metadata: yvUsdMetadata,
      ppsData,
      currentTimestamp: 300
    })[0]!

    expect(vault.status).toBe('missing_pps')
    expect(vault.issues).toContain('missing_pps')
    expect(vault.sharesFormatted).toBeCloseTo(100)
    expect(vault.baselineUnderlying).toBeCloseTo(100)
    expect(vault.currentUnderlying).toBeCloseTo(107.1)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(0)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(0)
    expect(vault.growthUnderlying).toBeNull()
    expect(vault.exitCount).toBe(0)
    expect(vault.unmatchedExitSharesFormatted).toBeCloseTo(0)
  })

  it('keeps locked yvUSD withdrawal growth in USDC-root units after a full exit', () => {
    const yvUsdMetadata = new Map<string, VaultMetadata>([
      [
        YVUSD_UNLOCKED_KEY,
        {
          address: YVUSD_UNLOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNDERLYING,
            symbol: 'USDC',
            decimals: 6
          },
          decimals: 6
        }
      ],
      [
        YVUSD_LOCKED_KEY,
        {
          address: YVUSD_LOCKED,
          chainId: 1,
          version: 'v3',
          category: 'stable',
          token: {
            address: YVUSD_UNLOCKED,
            symbol: 'yvUSD',
            decimals: 6
          },
          decimals: 6
        }
      ]
    ])
    const ppsData = new Map([
      [
        YVUSD_UNLOCKED_KEY,
        new Map([
          [100, 1],
          [200, 1.02],
          [300, 1.02]
        ])
      ],
      [
        YVUSD_LOCKED_KEY,
        new Map([
          [100, 1],
          [200, 1.05],
          [300, 1.05]
        ])
      ]
    ])
    const priceData = new Map([
      [
        `ethereum:${YVUSD_UNDERLYING}`,
        new Map([
          [100, 1],
          [200, 2],
          [300, 3]
        ])
      ],
      [
        `ethereum:${YVUSD_UNLOCKED}`,
        new Map([
          [100, 7],
          [200, 11],
          [300, 13]
        ])
      ]
    ])
    const events = [
      baseEvent({
        kind: 'deposit',
        id: 'locked-deposit',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 100,
        shares: 100n * YVUSD_ONE,
        assets: 100n * YVUSD_ONE,
        owner: USER,
        sender: USER
      }),
      baseEvent({
        kind: 'withdrawal',
        id: 'locked-withdrawal',
        vaultAddress: YVUSD_LOCKED,
        familyVaultAddress: YVUSD_LOCKED,
        blockTimestamp: 200,
        blockNumber: 2,
        shares: 100n * YVUSD_ONE,
        assets: 105n * YVUSD_ONE,
        owner: USER
      })
    ]
    const ledgers = buildProtocolReturnLedgers({
      events,
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData,
      priceData,
      currentTimestamp: 300
    })
    const vault = materializeProtocolReturnVaults({
      ledgers,
      metadata: yvUsdMetadata,
      ppsData,
      currentTimestamp: 300
    })[0]!
    const history = buildProtocolReturnHistorySeries({
      events,
      userAddress: USER,
      metadata: yvUsdMetadata,
      ppsData,
      priceData,
      timestamps: [100, 200, 300],
      selectedVaultKey: YVUSD_LOCKED_KEY
    })

    expect(vault.status).toBe('ok')
    expect(vault.baselineUnderlying).toBeCloseTo(100)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(7.1)
    expect(vault.baselineWeightUsd).toBeCloseTo(100)
    expect(vault.growthWeightUsd).toBeCloseTo(7.1)
    expect(vault.protocolReturnPct).toBeCloseTo(7.1)
    expect(history.map((point) => point.currentUnderlying)).toEqual([
      expect.closeTo(100),
      expect.closeTo(0),
      expect.closeTo(0)
    ])
    expect(history.map((point) => point.growthUnderlying)).toEqual([
      expect.closeTo(0),
      expect.closeTo(7.1),
      expect.closeTo(7.1)
    ])
  })

  it('stops emitting family growth index points after a vault is fully exited', () => {
    const ledgers = buildProtocolReturnLedgers({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      currentTimestamp: 300
    })
    const selectedVault = materializeProtocolReturnVaults({
      ledgers,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.1]
          ])
        ]
      ]),
      currentTimestamp: 300
    })[0]!

    const familyHistory = buildProtocolReturnFamilyHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 110n * ONE,
          owner: USER
        })
      ],
      userAddress: USER,
      metadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]]),
      timestamps: [100, 200, 300],
      selectedVaults: [selectedVault]
    })

    expect(familyHistory[0]?.dataPoints[0]?.growthIndex).toBeCloseTo(100)
    expect(familyHistory[0]?.dataPoints[1]?.growthIndex).toBeCloseTo(110)
    expect(familyHistory[0]?.dataPoints[2]?.growthIndex).toBeNull()
  })

  it('builds an aggregate growth index that does not step down when a new position opens', () => {
    const SECOND_VAULT = '0x0000000000000000000000000000000000000002'
    const SECOND_ASSET = '0x0000000000000000000000000000000000000003'
    const secondVaultKey = toVaultKey(1, SECOND_VAULT)
    const secondAssetPriceKey = `ethereum:${SECOND_ASSET.toLowerCase()}`
    const extendedMetadata = new Map<string, VaultMetadata>([
      ...metadata,
      [
        secondVaultKey,
        {
          address: SECOND_VAULT,
          chainId: 1,
          version: 'v3',
          category: 'volatile',
          token: {
            address: SECOND_ASSET,
            symbol: 'ETH',
            decimals: 18
          },
          decimals: 18
        }
      ]
    ])

    const history = buildProtocolReturnHistorySeries({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'first-deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'second-deposit',
          vaultAddress: SECOND_VAULT,
          familyVaultAddress: SECOND_VAULT,
          blockTimestamp: 200,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      userAddress: USER,
      metadata: extendedMetadata,
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.2]
          ])
        ],
        [
          secondVaultKey,
          new Map([
            [200, 1],
            [300, 1]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [100, 1],
            [200, 1],
            [300, 1]
          ])
        ],
        [
          secondAssetPriceKey,
          new Map([
            [200, 1],
            [300, 1]
          ])
        ]
      ]),
      timestamps: [100, 200, 300]
    })

    expect(history[0]?.protocolReturnPct).toBeCloseTo(0)
    expect(history[1]?.protocolReturnPct).toBeCloseTo(5)
    expect(history[2]?.protocolReturnPct).toBeCloseTo(10)
    expect(history[0]?.growthIndex).toBeCloseTo(100)
    expect(history[1]?.growthIndex).toBeCloseTo(110)
    expect(history[2]?.growthIndex).toBeCloseTo(115.2380952381)
  })

  it('does not over-assign deposit basis when a same-tx mint is partially forwarded out', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'router-deposit',
          transactionHash: '0xrouter',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'router-forward',
          transactionHash: '0xrouter',
          blockTimestamp: 100,
          logIndex: 1,
          sender: USER,
          receiver: OTHER,
          shares: 20n * ONE
        })
      ],
      ppsData: new Map([[VAULT_KEY, new Map([[300, 1]])]]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.sharesFormatted).toBeCloseTo(80)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(20)
    expect(vault.unrealizedBaselineUnderlying).toBeCloseTo(80)
    expect(vault.growthUnderlying).toBeCloseTo(0)
    expect(vault.protocolReturnPct).toBeCloseTo(0)
  })

  it('does not realize fake gains on same-tx same-family rollover flows', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'initial-deposit',
          blockTimestamp: 50,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'rollover-withdrawal',
          transactionHash: '0xrollover',
          blockTimestamp: 100,
          blockNumber: 2,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER
        }),
        baseEvent({
          kind: 'deposit',
          id: 'rollover-redeposit',
          transactionHash: '0xrollover',
          blockTimestamp: 100,
          blockNumber: 2,
          logIndex: 1,
          shares: 90n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [50, 1],
            [100, 1],
            [300, 1]
          ])
        ]
      ]),
      priceData: new Map([
        [
          ASSET_PRICE_KEY,
          new Map([
            [50, 1],
            [100, 1]
          ])
        ]
      ])
    })

    expect(vault.realizedGrowthUnderlying).toBeCloseTo(0)
    expect(vault.growthUnderlying).toBeCloseTo(-10)
    expect(vault.protocolReturnPct).toBeCloseTo(-5)
    expect(vault.baselineUnderlying).toBeCloseTo(200)
    expect(vault.sharesFormatted).toBeCloseTo(90)
  })

  it('closes positions when a user transfer-out is paired with a tx-scoped intermediary withdrawal', () => {
    const vault = materializeVault({
      events: [
        baseEvent({
          kind: 'deposit',
          id: 'deposit',
          blockTimestamp: 100,
          shares: 100n * ONE,
          assets: 100n * ONE,
          owner: USER,
          sender: USER
        }),
        baseEvent({
          kind: 'transfer',
          id: 'user-transfer-out',
          blockTimestamp: 200,
          blockNumber: 2,
          transactionHash: '0xrouter-exit',
          sender: USER,
          receiver: OTHER,
          shares: 100n * ONE,
          scopes: {
            address: true,
            tx: true
          }
        }),
        baseEvent({
          kind: 'withdrawal',
          id: 'router-withdrawal',
          blockTimestamp: 200,
          blockNumber: 2,
          transactionHash: '0xrouter-exit',
          owner: OTHER,
          shares: 100n * ONE,
          assets: 110n * ONE,
          scopes: {
            address: false,
            tx: true
          }
        })
      ],
      ppsData: new Map([
        [
          VAULT_KEY,
          new Map([
            [100, 1],
            [200, 1.1],
            [300, 1.1]
          ])
        ]
      ]),
      priceData: new Map([[ASSET_PRICE_KEY, new Map([[100, 1]])]])
    })

    expect(vault.sharesFormatted).toBeCloseTo(0)
    expect(vault.currentUnderlying).toBeCloseTo(0)
    expect(vault.realizedBaselineUnderlying).toBeCloseTo(100)
    expect(vault.realizedGrowthUnderlying).toBeCloseTo(10)
    expect(vault.unrealizedBaselineUnderlying).toBeCloseTo(0)
  })
})
