import type { TWrapped } from '@yearn/wrapped-contract'
import {
  type TPositionTimelineIndex,
  type TPositionTimelineIndexEntry,
  toSettledDayTimestamp
} from '@/server/lib/holdings/services/holdings'
import type { VaultMetadata } from '@/server/lib/holdings/types'

export function summarizeWrappedPositions(
  timeline: TPositionTimelineIndex,
  metadata: Map<string, VaultMetadata>,
  start: number,
  end: number,
  openingHistory: TPositionTimelineIndex = timeline
): TWrapped['vaults'] {
  return Array.from(timeline.entries())
    .flatMap(([key, entry]) => {
      const [chain, address] = key.split(':')
      const before = entry.timestamps.findLastIndex((ts) => ts < start)
      const opening = before < 0 ? 0n : entry.balances[before]!
      const history = openingHistory.get(key)
      const openingStart = opening > 0n && history ? positiveStreakAtBoundary(history, start, opening) : undefined
      const changes = entry.timestamps.flatMap((ts, index) =>
        ts >= start && ts <= end ? [{ ts, balance: entry.balances[index]! }] : []
      )
      const closesAtStart = changes[0]?.ts === start && changes[0].balance <= 0n
      const boundaries = [{ ts: start, balance: opening }, ...changes, { ts: end + 1, balance: 0n }]
      const summary = boundaries.reduce(
        (state, point, index) => {
          const previous = boundaries[index - 1]
          const duration = previous && previous.balance > 0n ? point.ts - previous.ts : 0
          const current = state.current + duration
          return {
            held: state.held + duration,
            longest: Math.max(state.longest, current),
            longestOverlapping: Math.max(state.longestOverlapping, current + (duration > 0 ? state.openingExtra : 0)),
            openingExtra: point.balance > 0n ? state.openingExtra : 0,
            current: point.balance > 0n ? current : 0,
            hasDailyPosition:
              state.hasDailyPosition || (duration > 0 && toSettledDayTimestamp(previous!.ts) < point.ts),
            complete: state.complete && point.balance >= 0n
          }
        },
        {
          held: 0,
          longest: 0,
          longestOverlapping: 0,
          openingExtra: openingStart === undefined ? 0 : start - openingStart,
          current: 0,
          hasDailyPosition: false,
          complete:
            opening >= 0n && entry.balances.every((balance, index) => entry.timestamps[index]! > end || balance >= 0n)
        }
      )
      if (summary.held === 0 && !changes.some((point) => point.balance > 0n)) return []
      const meta = metadata.get(key)
      return [
        {
          chainId: Number(chain),
          address: address!,
          label: meta?.token.symbol ?? `${address!.slice(0, 6)}…${address!.slice(-4)}`,
          heldDays: summary.held / 86400,
          longestStreakDays: summary.longest / 86400,
          longestOverlappingStreakDays:
            opening > 0n && !closesAtStart && openingStart === undefined ? null : summary.longestOverlapping / 86400,
          stillHolding: (changes.at(-1)?.balance ?? opening) > 0n,
          hasDailyPosition: summary.hasDailyPosition,
          isComplete: summary.complete && Boolean(meta)
        }
      ]
    })
    .sort((a, b) => b.heldDays - a.heldDays || a.chainId - b.chainId || a.address.localeCompare(b.address))
}

function positiveStreakAtBoundary(
  { timestamps, balances }: TPositionTimelineIndexEntry,
  boundary: number,
  opening: bigint
) {
  const before = timestamps.findLastIndex((ts) => ts < boundary)
  if (balances[before] !== opening || balances.slice(0, before + 1).some((balance) => balance < 0n)) return undefined
  const zero = balances.findLastIndex((balance, index) => index < before && balance === 0n)
  return timestamps[zero + 1]
}
