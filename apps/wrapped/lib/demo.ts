import { activityTypes } from '@wrapped/lib/monthlyActivity'
import { buildLocalActivityHours, localHourClock, type TWrapped } from '@yearn/wrapped-contract'

const monthly = (
  [
    [1, 0, 1, 0, 0],
    [1, 0, 0, 0, 0],
    [2, 1, 1, 1, 0],
    [0, 0, 0, 0, 0],
    [2, 0, 1, 0, 0],
    [0, 1, 0, 0, 1],
    [2, 0, 0, 0, 0],
    [1, 0, 0, 0, 0],
    [1, 1, 1, 0, 0],
    [1, 0, 1, 0, 0],
    [1, 0, 0, 0, 0]
  ] as const
).map(([deposits, withdrawals, transfers, stakes, unstakes], month) => ({
  month: `2026-${String(month + 1).padStart(2, '0')}`,
  count: deposits + withdrawals + transfers + stakes + unstakes,
  byType: { deposits, withdrawals, transfers, stakes, unstakes }
}))

// Deliberately fictional, deterministic and loaded only by the explicit demo action.
export const demo: TWrapped = {
  version: 2,
  address: '0x0000000000000000000000000000000000000000',
  generatedAt: '2026-11-17T00:00:00.000Z',
  source: 'yearn-holdings',
  period: { year: 2026, start: '2026-01-01', end: '2026-11-16', partial: true },
  coverage: {
    isComplete: true,
    issues: [],
    chains: [
      { id: 1, name: 'ethereum' },
      { id: 8453, name: 'base' }
    ]
  },
  firstActivity: Date.UTC(2025, 3, 12) / 1000,
  highlights: {
    depositChains: [
      { id: 1, name: 'ethereum' },
      { id: 8453, name: 'base' }
    ],
    chainBalances: Array.from({ length: 11 }, (_, month) => ({
      date: month === 10 ? '2026-11-16' : new Date(Date.UTC(2026, month + 1, 0)).toISOString().slice(0, 10),
      values: [
        { chainId: 1, usd: 820 + month * 69 },
        { chainId: 8453, usd: month < 2 ? 0 : 330 + (month - 2) * 33 }
      ]
    })),
    goTo: { chainId: 1, address: '0x1111111111111111111111111111111111111111', label: 'USDC', deposits: 7 },
    vaultResults: {
      vaultCount: 3,
      pps: {
        covered: 3,
        winner: {
          chainId: 8453,
          address: '0x2222222222222222222222222222222222222222',
          label: 'WETH',
          pct: 11.8,
          points: Array.from({ length: 180 }, (_, day) => ({
            date: new Date(Date.UTC(2026, 10, 16 - 179 + day)).toISOString().slice(0, 10),
            value: 100 + 11.8 * (day / 179) ** 1.4 + 0.35 * Math.sin((day / 179) * Math.PI * 6)
          }))
        }
      },
      earnings: {
        covered: 3,
        totalUsd: 184.75,
        history: {
          dates: Array.from({ length: 321 }, (_, day) =>
            new Date(Date.UTC(2025, 11, 31 + day)).toISOString().slice(0, 10)
          ),
          vaults: [
            { chainId: 1, address: '0x1111111111111111111111111111111111111111', usd: 105.24 },
            { chainId: 8453, address: '0x2222222222222222222222222222222222222222', usd: 58.1 },
            { chainId: 1, address: '0x3333333333333333333333333333333333333333', usd: 21.41 }
          ].map(({ chainId, address, usd }, index) => ({
            chainId,
            address,
            values: Array.from({ length: 321 }, (_, day) =>
              day === 320
                ? usd
                : index === 0
                  ? usd * (day / 320) ** 1.3 + 0.6 * Math.sin(day / 12)
                  : usd * (day / 320) ** (1 + index * 0.25)
            )
          }))
        },
        winner: {
          chainId: 1,
          address: '0x1111111111111111111111111111111111111111',
          label: 'USDC',
          usd: 105.24,
          points: Array.from({ length: 321 }, (_, day) => ({
            date: new Date(Date.UTC(2025, 11, 31 + day)).toISOString().slice(0, 10),
            value: day === 320 ? 105.24 : 105.24 * (day / 320) ** 1.3 + 0.6 * Math.sin(day / 12)
          }))
        }
      }
    }
  },
  return: {
    pct: 7.42,
    baselineDate: '2025-12-31',
    isComplete: true,
    points: Array.from({ length: 320 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
      value: 100 + (7.42 * index) / 319
    }))
  },
  vaults: [
    {
      chainId: 1,
      address: '0x1111111111111111111111111111111111111111',
      label: 'USDC',
      heldDays: 320,
      longestStreakDays: 320,
      stillHolding: true,
      isComplete: true
    },
    {
      chainId: 8453,
      address: '0x2222222222222222222222222222222222222222',
      label: 'WETH',
      heldDays: 180,
      longestStreakDays: 150,
      stillHolding: true,
      isComplete: true
    },
    {
      chainId: 1,
      address: '0x3333333333333333333333333333333333333333',
      label: 'DAI',
      heldDays: 90,
      longestStreakDays: 90,
      stillHolding: false,
      isComplete: true
    }
  ],
  activity: {
    portfolioFlowDays: monthly
      .filter(({ byType }) => byType.deposits || byType.withdrawals)
      .map(({ month, byType }) => ({
        date: month + '-15',
        deposits: byType.deposits,
        swaps: 0,
        transfersIn: 0,
        transfersOut: 0,
        netTransfers: [],
        assetFlows: [
          ...(byType.deposits
            ? [
                {
                  action: 'deposit' as const,
                  chainId: 1,
                  address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
                  symbol: 'USDC',
                  amount: 100 * byType.deposits
                }
              ]
            : []),
          ...(byType.withdrawals
            ? [
                {
                  action: 'withdraw' as const,
                  chainId: 1,
                  address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
                  symbol: 'USDC',
                  amount: 50 * byType.withdrawals
                }
              ]
            : [])
        ],
        withdrawals: byType.withdrawals
      })),
    deposits: 12,
    withdrawals: 3,
    transfers: 5,
    monthly,
    hours: Array.from({ length: 24 }, (_, hour) => ([8, 14].includes(hour) ? 6 : [15, 20].includes(hour) ? 5 : 0))
  }
}

export const demoVaultBalances = demo.highlights!.chainBalances.map(({ date, values }) => ({
  date,
  vaults: demo.vaults.map(({ chainId, address }, index) => ({
    chainId,
    address,
    usd: values.find((chain) => chain.chainId === chainId)!.usd! * [0.76, 1, 0.24][index]!
  }))
}))

export function demoLocalActivityHours() {
  const clock = localHourClock(Intl.DateTimeFormat().resolvedOptions().timeZone)
  if (!clock) return undefined
  const hours = demo.activity.hours.flatMap((count, hour) => Array<number>(count).fill(hour))
  const events = demo.activity.monthly
    .flatMap(({ byType }, month) =>
      activityTypes.flatMap(({ key: type }) => Array.from({ length: byType?.[type] ?? 0 }, () => ({ month, type })))
    )
    .map(({ month, type }, index) => ({
      timestamp: Date.UTC(2026, month, 15, hours[index]!, (index % 6) * 10) / 1000,
      type
    }))
  return buildLocalActivityHours(events, clock)
}
