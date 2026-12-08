import { isDormantStory, longestHold } from '@wrapped/lib/highlights'
import type { TStoredStory } from '@wrapped/server/storedRecap'
import type { TBundleRecapFacts, TRecapRankMetric, TWrapped } from '@yearn/wrapped-contract'

export function bundleRecapFacts(records: TStoredStory[], walletCount: number): TBundleRecapFacts | undefined {
  const members = records.flatMap((record) =>
    record?.snapshotStory ? [{ ...record, snapshotStory: record.snapshotStory }] : []
  )
  const through = members[0]?.payload.period.end
  if (!through) return undefined

  const bestRank = (
    card: keyof TBundleRecapFacts['comparisons'],
    metric: TRecapRankMetric,
    eligible: (payload: TWrapped, value: number) => boolean = () => true
  ) =>
    members
      .flatMap(({ payload, snapshotStory }) => {
        const rank = snapshotStory.presentation.comparisons[card]
        return rank?.kind === 'rank' && rank.metric === metric && eligible(payload, rank.value) ? [rank] : []
      })
      .toSorted((a, b) => b.beaten / b.population - a.beaten / a.population || b.value - a.value)[0]

  const comparisons = {
    vaults: bestRank('vaults', 'vault_count'),
    growth: bestRank('growth', 'return_pct', (payload) => payload.return.isComplete && !payload.return.partial),
    loyalty: bestRank(
      'loyalty',
      'longest_hold_days_lifetime',
      (payload) => (longestHold(payload.vaults)?.longestStreakDays ?? 0) >= 30
    ),
    rhythm: bestRank('rhythm', 'moves', (_, value) => value >= 40)
  } satisfies TBundleRecapFacts['comparisons']

  const early = members
    .flatMap(({ payload, snapshotStory }) =>
      isDormantStory(payload.vaults, snapshotStory.story) ? [] : snapshotStory.story.earlyVaults
    )
    .toSorted((a, b) => (b.depositedAfter ?? -1) - (a.depositedAfter ?? -1))[0]
  const yearnYear =
    members.length === walletCount &&
    members.every(({ payload, snapshotStory }) => isDormantStory(payload.vaults, snapshotStory.story))
      ? members[0]?.snapshotStory.story.yearnYear
      : undefined
  if (!Object.values(comparisons).some(Boolean) && !early && !yearnYear?.activeWallets) return undefined

  return { through, comparisons, earlyVault: early, yearnYear }
}
