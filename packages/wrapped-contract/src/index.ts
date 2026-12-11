import { z } from 'zod'

const finite = z.number().finite()
const performanceAddress = z.string().regex(/^0x[a-fA-F0-9]{40}$/)
const storyAddress = z.union([performanceAddress, z.string().regex(/^bundle-growth:v1:[a-f0-9]{64}$/)])
export const MAX_WRAPPED_BUNDLE_WALLETS = 20
export const wrappedBundleSizeMessage = `Yearn Wrapped supports up to ${MAX_WRAPPED_BUNDLE_WALLETS} wallets per recap.`
const recapBundleAddresses = z
  .array(z.string().regex(/^0x(?!0{40}$)[a-fA-F0-9]{40}$/))
  .min(1)
  .max(MAX_WRAPPED_BUNDLE_WALLETS, wrappedBundleSizeMessage)
  .transform((wallets) => [...new Set(wallets.map((wallet) => wallet.toLowerCase()))].sort())
export const wrappedBundleRequestSchema = z.object({ addresses: recapBundleAddresses, timeZone: z.string().optional() })
const count = finite.int().nonnegative()
const point = z.object({ date: z.iso.date(), value: finite.nullable() })
const tokenAmount = z.object({
  chainId: count,
  address: performanceAddress,
  symbol: z.string(),
  amount: finite.nullable()
})
const resultVault = z.object({ chainId: count, address: performanceAddress, label: z.string().max(200) })
const vaultResults = z.object({
  vaultCount: count,
  pps: z.object({
    covered: count,
    excluded: z.array(resultVault).optional(),
    winner: resultVault.extend({ pct: finite, points: z.array(point).max(367) }).nullable()
  }),
  earnings: z.object({
    covered: count,
    excluded: z.array(resultVault).optional(),
    totalUsd: finite.nullable(),
    history: z
      .object({
        dates: z.array(z.iso.date()).max(367),
        vaults: z.array(
          z.object({ chainId: count, address: performanceAddress, values: z.array(finite.nullable()).max(367) })
        )
      })
      .refine(({ dates, vaults }) => vaults.every(({ values }) => values.length === dates.length))
      .optional(),
    winner: resultVault.extend({ usd: finite, points: z.array(point).max(367).optional() }).nullable()
  })
})
export type TWrappedVaultResults = z.infer<typeof vaultResults>
const balanceCoverage = z.enum(['complete', 'partial', 'unavailable'])
export type TBalanceCoverage = z.infer<typeof balanceCoverage>
const activityCounts = z.object({
  deposits: count,
  withdrawals: count,
  transfers: count,
  stakes: count,
  unstakes: count
})
export type TActivityCounts = z.infer<typeof activityCounts>
export const emptyActivityCounts = (): TActivityCounts => ({
  deposits: 0,
  withdrawals: 0,
  transfers: 0,
  stakes: 0,
  unstakes: 0
})
const totalActivityCounts = (counts: TActivityCounts) => Object.values(counts).reduce((sum, value) => sum + value, 0)
const activityMonth = z
  .object({ month: z.string().regex(/^2026-\d{2}$/), count, byType: activityCounts.optional() })
  .refine((month) => !month.byType || totalActivityCounts(month.byType) === month.count, {
    message: 'Activity type counts must add up to the monthly total.',
    path: ['byType']
  })
const localActivityHours = z
  .object({
    timeZone: z.string().min(1).max(128),
    counts: z.array(count).length(24),
    byType: z.array(activityCounts).length(24).optional()
  })
  .refine(
    ({ counts, byType }) => !byType || byType.every((hour, index) => totalActivityCounts(hour) === counts[index]),
    {
      message: 'Activity type counts must add up to each local hourly total.',
      path: ['byType']
    }
  )
export type TLocalActivityHours = z.infer<typeof localActivityHours>
const governance = z.object({
  symbols: z.array(z.string()),
  snapshots: z.array(z.object({ date: z.iso.date(), values: z.array(finite.nullable()) })),
  rewards: finite.nullable(),
  rewardSharePriceUsd: finite.positive().nullable().optional(),
  rewardBreakdown: z.object({ claimed: finite, unclaimed: finite }).optional(),
  ballots: z
    .array(
      z.object({
        proposal: z.string(),
        status: z.string().optional(),
        title: z.string().max(240).optional(),
        deployment: performanceAddress,
        wallet: performanceAddress,
        timestamp: count,
        yesPct: finite.min(0).max(100),
        tx: z.string().regex(/^0x[a-fA-F0-9]{64}$/)
      })
    )
    .nullable()
})
export const UPYFI_PER_YFI = 69_420
export type TWrappedGovernance = z.infer<typeof governance>
const highlights = z.object({
  governance: governance.optional(),
  vaultResults: vaultResults.optional(),
  depositChains: z.array(z.object({ id: count, name: z.string().max(80) })).max(30),
  vaultBalances: z
    .array(
      z.object({
        date: z.iso.date(),
        vaults: z.array(
          z.object({
            chainId: count,
            address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
            usd: finite.nonnegative().nullable()
          })
        )
      })
    )
    .max(366)
    .optional(),
  chainBalances: z
    .array(
      z.object({
        date: z.iso.date(),
        values: z
          .array(
            z.object({ chainId: count, usd: finite.nonnegative().nullable(), coverage: balanceCoverage.optional() })
          )
          .max(30)
      })
    )
    .max(12),
  goTo: z
    .object({
      chainId: count,
      address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
      label: z.string().max(200),
      deposits: count.positive()
    })
    .nullable()
})
export type TWrappedHighlights = z.infer<typeof highlights>

export function vaultDustFilter(balances: TWrappedHighlights['vaultBalances']) {
  const keyOf = ({ chainId, address }: { chainId: number; address: string }) => `${chainId}:${address.toLowerCase()}`
  const peaks = new Map<string, number>()
  balances?.forEach(({ vaults }) => {
    vaults.forEach((vault) => {
      if (vault.usd === null) return
      const key = keyOf(vault)
      peaks.set(key, Math.max(vault.usd, peaks.get(key) ?? 0))
    })
  })
  // Keep vaults without any measured USD balance. A measured zero is still dust.
  return (vault: { chainId: number; address: string }) => (peaks.get(keyOf(vault)) ?? Infinity) >= 0.1
}

type TPpsVault = NonNullable<TWrappedVaultResults['pps']['winner']>

export function bestVaultByPps(
  candidates: readonly TPpsVault[],
  balances: TWrappedHighlights['vaultBalances'],
  savedWinner?: TPpsVault
): TPpsVault | null {
  const eligible = vaultDustFilter(balances)
  if (savedWinner && eligible(savedWinner)) return savedWinner
  return candidates.reduce<TPpsVault | null>(
    (best, vault) => (eligible(vault) && (best === null || vault.pct > best.pct) ? vault : best),
    null
  )
}
type TActivityEvent = { timestamp: number; type: keyof TActivityCounts }

export function localHourClock(timeZone: string): Intl.DateTimeFormat | null {
  if (timeZone.length > 128) return null
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' })
  } catch {
    return null
  }
}

export function buildLocalActivityHours(events: TActivityEvent[], clock: Intl.DateTimeFormat): TLocalActivityHours {
  const counts = Array.from({ length: 24 }, () => 0)
  const byType = Array.from({ length: 24 }, emptyActivityCounts)
  events.forEach(({ timestamp, type }) => {
    const hour = Number(clock.format(timestamp * 1000))
    counts[hour]! += 1
    byType[hour]![type] += 1
  })
  return { timeZone: clock.resolvedOptions().timeZone, counts, byType }
}
export const wrappedSchema = z
  .object({
    version: z.literal(2),
    address: storyAddress,
    addresses: recapBundleAddresses.optional(),
    generatedAt: z.iso.datetime(),
    source: z.enum(['yearn-holdings', 'wrapped-snapshot']),
    period: z.object({ year: z.literal(2026), start: z.iso.date(), end: z.iso.date(), partial: z.boolean() }),
    coverage: z.object({
      isComplete: z.boolean(),
      issues: z.array(z.string().max(300)).max(200),
      chains: z.array(z.object({ id: count, name: z.string().max(80) })).max(30)
    }),
    firstActivity: count.nullable(),
    highlights: highlights.optional(),
    return: z.object({
      pct: finite.nullable(),
      baselineDate: z.iso.date().nullable(),
      isComplete: z.boolean(),
      points: z.array(point).max(367),
      partial: z.object({ pct: finite, points: z.array(point).max(367) }).optional()
    }),
    vaults: z
      .array(
        z.object({
          chainId: count,
          address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
          label: z.string().max(200),
          heldDays: finite.nonnegative(),
          longestStreakDays: finite.nonnegative(),
          // Full duration of the longest positive streak intersecting the recap.
          // Null means the opening streak cannot be dated; absent in old snapshots.
          longestOverlappingStreakDays: finite.nonnegative().nullable().optional(),
          stillHolding: z.boolean(),
          hasDailyPosition: z.boolean().optional(),
          isComplete: z.boolean()
        })
      )
      .max(2000),
    activity: z.object({
      deposits: count,
      withdrawals: count,
      transfers: count,
      portfolioFlowDays: z
        .array(
          z.object({
            date: z.iso.date(),
            deposits: count,
            withdrawals: count,
            swaps: count,
            transfersIn: count,
            transfersOut: count,
            netTransfers: z.array(tokenAmount),
            assetFlows: z.array(tokenAmount.extend({ action: z.enum(['deposit', 'withdraw']) })).optional()
          })
        )
        .max(366)
        .optional(),
      monthly: z.array(activityMonth).max(12),
      hours: z.array(count).length(24),
      localHours: localActivityHours.optional()
    })
  })
  .superRefine((payload, context) => {
    const { address, addresses } = payload
    const validIdentity =
      addresses?.length === 1
        ? addresses[0] === address.toLowerCase()
        : Boolean(addresses) === address.startsWith('bundle-growth:')
    if (!validIdentity) {
      context.addIssue({ code: 'custom', message: 'Wallets must match the recap identity.', path: ['addresses'] })
    }
    const { hours, localHours } = payload.activity
    if (
      localHours &&
      localHours.counts.reduce((sum, count) => sum + count, 0) !== hours.reduce((sum, count) => sum + count, 0)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Local and UTC hourly totals must describe the same events.',
        path: ['activity', 'localHours']
      })
    }
    if (payload.return.pct !== null && (!payload.return.isComplete || payload.return.baselineDate === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A numeric return requires complete index coverage and a baseline.',
        path: ['return']
      })
    }
    if (payload.return.isComplete && payload.return.pct === null) {
      context.addIssue({
        code: 'custom',
        message: 'A complete return requires a finite percentage.',
        path: ['return', 'pct']
      })
    }
    if (payload.return.partial && (payload.return.isComplete || payload.return.baselineDate === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A partial return requires incomplete index coverage and a baseline.',
        path: ['return', 'partial']
      })
    }
  })

export type TWrapped = z.infer<typeof wrappedSchema>

export function parseWrapped(input: unknown): TWrapped {
  return wrappedSchema.parse(input)
}

const performanceDate = z.iso.date()
export const livePerformanceSchema = z.object({
  address: storyAddress,
  generatedAt: z.iso.datetime(),
  end: performanceDate,
  issues: z.array(z.string()),
  snapshots: z.array(
    z.object({
      date: performanceDate,
      totalUsd: finite.nullable(),
      complete: z.boolean(),
      vaults: z.array(
        z.object({ chainId: z.number().int(), address: performanceAddress, label: z.string(), usd: finite.nullable() })
      )
    })
  ),
  balance: z.array(point.extend({ coverage: balanceCoverage.optional() })),
  families: z.array(
    z.object({
      chainId: z.number().int(),
      address: performanceAddress,
      label: z.string(),
      returnPct: finite.nullable(),
      drawdown: finite.nullable(),
      contributionPp: finite.nullable(),
      contributionPoints: z.array(z.object({ date: performanceDate, value: finite.nullable() })).optional(),
      baselineDate: performanceDate.nullable(),
      endDate: performanceDate.nullable(),
      points: z.array(z.object({ date: performanceDate, value: finite.nullable() }))
    })
  )
})
export type TLivePerformance = z.infer<typeof livePerformanceSchema>
export const parseLivePerformance = (input: unknown): TLivePerformance => livePerformanceSchema.parse(input)
export const performanceHistoryInput = z.object({
  address: storyAddress,
  summary: z.object({
    isComplete: z.boolean(),
    totalVaults: z.number().int(),
    growthIsPartial: z.object({ index: z.boolean() }).passthrough().optional()
  }),
  dataPoints: z.array(z.object({ timestamp: finite, growthIndex: finite.nullable() })),
  familySeries: z.array(
    z.object({
      chainId: z.number().int(),
      vaultAddress: performanceAddress,
      symbol: z.string().nullable(),
      status: z.string(),
      dataPoints: z.array(
        z.object({
          timestamp: finite,
          growthIndex: finite.nullable(),
          growthIndexContribution: finite.nullable().optional()
        })
      )
    })
  )
})
export const wrappedBundleSourceSchema = z.object({ payload: wrappedSchema, history: performanceHistoryInput })
export const performanceBreakdownInput = z.object({
  address: performanceAddress,
  date: performanceDate,
  summary: z.object({
    totalUsdValue: finite,
    missingMetadata: finite,
    missingPps: finite,
    missingPrice: finite,
    hasIncompleteShares: z.boolean().optional()
  }),
  vaults: z.array(
    z.object({
      chainId: z.number().int(),
      vaultAddress: performanceAddress,
      usdValue: finite.nullable(),
      status: z.string(),
      metadata: z.object({ symbol: z.string() }).nullable()
    })
  )
})
export const performanceBalanceInput = z.object({
  address: performanceAddress,
  dataPoints: z.array(point.extend({ coverage: balanceCoverage }))
})

export const vaultIdentitiesSchema = z.object({
  vaults: z
    .array(
      z.object({
        chainId: count,
        address: performanceAddress,
        name: z.string().max(200),
        assetSymbol: z.string().max(100),
        logo: z.string().nullable(),
        chainLogo: z.string()
      })
    )
    .max(2000)
})
export type TVaultIdentity = z.infer<typeof vaultIdentitiesSchema>['vaults'][number]
export const recapInsightsSchema = z.object({
  population: count,
  /** Peak balance stayed under the dust floor: the wallet is outside the comparison group; hide money cards. */
  dust: z.boolean(),
  comparisonEligible: z.boolean(),
  lines: z.array(
    z.object({
      id: z.string(),
      bucket: z.enum(['top1', 'top5', 'top10', 'top25', 'top50']).optional(),
      share: finite.nullable().optional()
    })
  )
})
export type TRecapInsights = z.infer<typeof recapInsightsSchema>

export const recapRankMetrics = [
  'yearn_since',
  'vault_count',
  'chain_count',
  'longest_hold_days_lifetime',
  'active_months',
  'moves',
  'return_pct'
] as const
export type TRecapRankMetric = (typeof recapRankMetrics)[number]
const comparisonBase = {
  /** Size of the comparison group the share is measured against. */
  population: count.positive(),
  /** Fraction of the group that ties or beats this wallet (rank) or shares the trait. Smaller is rarer. */
  share: finite.min(0).max(1)
}
const recapComparisonSchema = z.discriminatedUnion('kind', [
  // "More vaults than 87% of Yearn users": beaten = wallets strictly behind this one; value = the wallet's own figure.
  z.object({
    kind: z.literal('rank'),
    metric: z.enum(recapRankMetrics),
    value: finite,
    beaten: count,
    ...comparisonBase
  }),
  // "Only 2% of Yearn users held WETH on Base this year." The label already disambiguates repeated names by chain.
  z.object({ kind: z.literal('rareVault'), vault: resultVault, ...comparisonBase }),
  // "One of the 12% who never withdrew in 2026."
  z.object({ kind: z.literal('trait'), trait: z.enum(['held_all_year', 'never_withdrew']), ...comparisonBase }),
  // rare: under the release's rarity threshold ("Only 4% of Yearn users are Chain Hoppers.");
  // otherwise a common-but-notable trait ("One of the 12% who are Chain Hoppers.").
  z.object({ kind: z.literal('persona'), persona: z.string().min(1).max(80), rare: z.boolean(), ...comparisonBase })
])
export type TRecapComparison = z.infer<typeof recapComparisonSchema>
export const recapComparisonCards = ['identity', 'vaults', 'growth', 'mvp', 'loyalty', 'rhythm', 'persona'] as const
export const recapPresentationSchema = z.object({
  /** At most one comparison per card, already chosen as the strongest the wallet qualifies for. */
  comparisons: z.object(
    Object.fromEntries(recapComparisonCards.map((card) => [card, recapComparisonSchema.optional()])) as Record<
      (typeof recapComparisonCards)[number],
      z.ZodOptional<typeof recapComparisonSchema>
    >
  ),
  utcPersona: z.string().min(1).max(80),
  longestHold: z.object({ days: count, label: z.string().max(200) }).nullable(),
  yearsRunning: count,
  monthStreak: count,
  heldFullPeriod: z.boolean(),
  neverWithdrew: z.boolean(),
  retiredVault: resultVault.nullable()
})
export type TRecapPresentation = z.infer<typeof recapPresentationSchema>
const vaultRef = z.object({ chainId: count, address: performanceAddress })
const vaultName = z.string().max(200)
/** Wallet facts the story cards need beyond the recap payload. Facts only; the app words them. */
export const recapStorySchema = z.object({
  /** The wallet's own 2026 moves: deposits, withdrawals and shares it sent. Receiving shares is not a move. */
  ownMoves: count,
  /** First indexed deposit of 2026. Label is null when the vault has no readable name. */
  firstDeposit: vaultRef.extend({ timestamp: count, label: vaultName.nullable() }).nullable(),
  /** Vaults the wallet entered early (90-day window, 20+ depositors, half came later), best first. */
  earlyVaults: z
    .array(
      vaultRef.extend({
        label: vaultName,
        launchedAt: count,
        /** Days from launch to the wallet's entry. */
        day: finite.nonnegative(),
        /** Share of the vault's depositors who first got in after this wallet. */
        depositedAfter: finite.min(0).max(1).nullable()
      })
    )
    .max(3),
  /** Vaults Yearn retired that still hold this wallet's shares. They are left out of the story. */
  retiredVaults: z.array(vaultRef).max(2000),
  /** The vault behind presentation.longestHold. */
  longestHoldVault: vaultRef.nullable(),
  /** For a dormant wallet: a strong large vault from 2026, preferably in an asset it used to hold. */
  missed: z
    .object({
      chainId: count,
      label: vaultName,
      assetSymbol: z.string().max(100).nullable(),
      returnPct: finite,
      sameAsset: z.boolean()
    })
    .nullable(),
  /** Yearn's whole 2026, the same for every wallet in the release. */
  yearnYear: z
    .object({
      activeWallets: count,
      deposits: count,
      vaults: count,
      chains: count,
      topVault: z.object({ label: vaultName, returnPct: finite }).nullable()
    })
    .nullable()
})
export type TRecapStory = z.infer<typeof recapStorySchema>

export const snapshotStorySchema = z.object({
  insights: recapInsightsSchema,
  presentation: recapPresentationSchema,
  story: recapStorySchema
})
export type TSnapshotStory = z.infer<typeof snapshotStorySchema>

const bundleRecapFactsSchema = z.object({
  through: z.iso.date(),
  comparisons: recapPresentationSchema.shape.comparisons.pick({
    vaults: true,
    growth: true,
    loyalty: true,
    rhythm: true
  }),
  longestHold: vaultRef.extend({ days: count, label: vaultName }).optional(),
  earlyVault: recapStorySchema.shape.earlyVaults.element.optional(),
  yearnYear: recapStorySchema.shape.yearnYear.optional()
})
export type TBundleRecapFacts = z.infer<typeof bundleRecapFactsSchema>

export const wrappedBundleStorySchema = z.object({
  payload: wrappedSchema,
  performance: livePerformanceSchema,
  identities: vaultIdentitiesSchema.shape.vaults,
  snapshotStory: snapshotStorySchema.optional(),
  bundleFacts: bundleRecapFactsSchema.optional()
})
export const storedRecapSchema = z
  .object({
    version: z.literal(1),
    snapshot: z.iso.date(),
    generatedAt: z.iso.datetime(),
    recap: wrappedBundleStorySchema.omit({ performance: true, snapshotStory: true, bundleFacts: true }),
    performance: livePerformanceSchema,
    ...snapshotStorySchema.partial().shape,
    eventTimes2026: z.array(z.tuple([count, z.enum(['deposits', 'withdrawals', 'transfers', 'stakes', 'unstakes'])]))
  })
  .refine(({ recap: { payload }, performance, snapshot, generatedAt, eventTimes2026 }) => {
    const start = Date.parse(payload.period.start) / 1000
    const cutoff = Date.parse(snapshot) / 1000 + 86_400
    return (
      payload.source === 'wrapped-snapshot' &&
      !payload.addresses &&
      payload.period.end === snapshot &&
      performance.end === snapshot &&
      performance.address === payload.address &&
      payload.generatedAt === generatedAt &&
      performance.generatedAt === generatedAt &&
      eventTimes2026.length === payload.activity.hours.reduce((total, hour) => total + hour, 0) &&
      eventTimes2026.every(([timestamp]) => timestamp >= start && timestamp < cutoff)
    )
  }, 'Stored recap data must match the wallet and snapshot.')

export const vaultIdentitySnapshotSchema = z.object({
  address: performanceAddress,
  chainId: count,
  name: z.string().optional(),
  asset: z.object({ address: performanceAddress, symbol: z.string().optional() }).nullable().optional(),
  meta: z
    .object({
      name: z.string().optional(),
      displayName: z.string().optional(),
      token: z.object({ address: performanceAddress, symbol: z.string().optional() }).nullable().optional()
    })
    .nullable()
    .optional()
})

export function summarizeSettledChainBalances(
  vaults: Array<{ chainId: number; usd: number | null }>,
  chainIds: number[]
) {
  return chainIds.map((chainId) => {
    const held = vaults.filter((vault) => vault.chainId === chainId)
    const values = held.flatMap(({ usd }) => (usd === null ? [] : [usd]))
    const coverage: TBalanceCoverage =
      held.length === values.length ? 'complete' : values.length > 0 ? 'partial' : 'unavailable'
    return { chainId, usd: coverage === 'unavailable' ? null : values.reduce((sum, value) => sum + value, 0), coverage }
  })
}
