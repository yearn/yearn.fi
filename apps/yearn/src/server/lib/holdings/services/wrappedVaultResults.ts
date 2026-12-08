import {
  bestVaultByPps,
  type TWrapped,
  type TWrappedHighlights,
  type TWrappedVaultResults
} from '@yearn/wrapped-contract'
import {
  getIndexedShareBalanceAtTimestamp,
  type TPositionTimelineIndex,
  timestampToDateString
} from '@/server/lib/holdings/services/holdings'
import { resolveNestedVaultValuation } from '@/server/lib/holdings/services/nestedVaultPrices'
import { toVaultKey } from '@/server/lib/holdings/services/pnlShared'
import { getAnnualVaultEarnings } from '@/server/lib/holdings/services/pnlSimple'
import type { TRawPnlEvent } from '@/server/lib/holdings/services/pnlTypes'
import {
  getSettledPpsContext,
  type TSettledAddressScopedContext
} from '@/server/lib/holdings/services/settledHoldingsContext'

type TRecapVault = TWrapped['vaults'][number]

export function heldPpsPerformance(
  vault: TRecapVault,
  index: TPositionTimelineIndex,
  timestamps: number[],
  pricePerShare: (timestamp: number) => number | null
): TWrappedVaultResults['pps']['winner'] {
  if (!vault.isComplete || !timestamps.length) return null
  const { chainId, address, label } = vault
  const first = timestamps[0]!
  const end = timestamps.at(-1)!
  const snapshots = new Set(timestamps)
  const changes = index.get(toVaultKey(chainId, address))?.timestamps ?? []
  const sampleTimes = [...new Set([...timestamps, ...changes.filter((ts) => ts > first && ts <= end)])].toSorted(
    (left, right) => left - right
  )
  const points = new Map<string, number | null>()
  const state = { held: false, value: 100, pps: null as number | null, complete: true }
  sampleTimes.forEach((timestamp) => {
    const held = getIndexedShareBalanceAtTimestamp(index, address, chainId, timestamp) > 0n
    const date = timestampToDateString(timestamp)
    if (held || state.held) {
      const pps = pricePerShare(timestamp)
      if (pps === null || !Number.isFinite(pps) || pps <= 0) state.complete = false
      else if (state.pps !== null) state.value *= pps / state.pps
      state.pps = held ? pps : null
      points.set(date, state.value)
    } else if (snapshots.has(timestamp) && !points.has(date)) points.set(date, null)
    state.held = held
  })

  const daily = Array.from(points, ([date, value]) => ({ date, value }))
  const start = daily.findIndex(({ value }) => value !== null)
  const close = daily.findLastIndex(({ value }) => value !== null)
  if (!state.complete || start < 0 || close <= start || !Number.isFinite(state.value)) return null
  return { chainId, address, label, pct: state.value - 100, points: daily.slice(start, close + 1) }
}

function excludedVaults(vaults: TRecapVault[], ranked: { chainId: number; address: string }[]) {
  const included = new Set(ranked.map(({ chainId, address }) => toVaultKey(chainId, address)))
  return vaults
    .filter(({ chainId, address }) => !included.has(toVaultKey(chainId, address)))
    .map(({ chainId, address, label }) => ({ chainId, address, label }))
}

export async function getWrappedEarnings(
  args: Omit<Parameters<typeof getAnnualVaultEarnings>[0], 'positions'> & { vaults: TRecapVault[] }
): Promise<TWrappedVaultResults['earnings']> {
  const { index, vaults, start, end, frozenPrices } = args
  const positions = vaults
    .filter(({ isComplete }) => isComplete)
    .map(({ chainId, address }) => ({
      chainId,
      address,
      openingShares: getIndexedShareBalanceAtTimestamp(index, address, chainId, start - 1),
      closingShares: getIndexedShareBalanceAtTimestamp(index, address, chainId, end)
    }))
  const annualEarnings =
    frozenPrices && !positions.length
      ? null
      : await getAnnualVaultEarnings({ ...args, positions }).catch((error) => {
          if (frozenPrices) throw error
          return null
        })
  const earnings = vaults
    .flatMap(({ chainId, address, label, isComplete }) => {
      const usd = annualEarnings?.totals.get(toVaultKey(chainId, address))
      return isComplete && usd != null ? [{ chainId, address, label, usd }] : []
    })
    .sort((a, b) => b.usd - a.usd)
  const winner = earnings[0]
  const history = annualEarnings?.history
  const winnerHistory =
    winner && history?.vaults.find((vault) => vault.chainId === winner.chainId && vault.address === winner.address)
  return {
    covered: earnings.length,
    excluded: excludedVaults(vaults, earnings),
    history,
    totalUsd: earnings.length ? earnings.reduce((sum, vault) => sum + vault.usd, 0) : null,
    winner: winner
      ? {
          ...winner,
          points:
            winnerHistory && history
              ? history.dates.map((date, i) => ({ date, value: winnerHistory.values[i]! }))
              : undefined
        }
      : null
  }
}

export async function getWrappedVaultResults(args: {
  context: TSettledAddressScopedContext
  index: TPositionTimelineIndex
  vaults: TRecapVault[]
  events: TRawPnlEvent[]
  bundleMembers?: ReadonlySet<string>
  start: number
  end: number
  timestamps: number[]
  balances: Promise<TWrappedHighlights['vaultBalances']>
}): Promise<TWrappedVaultResults> {
  const { context, index, vaults, start } = args
  const { ppsData } = await getSettledPpsContext({ userAddress: context.address, context })
  const earnings = getWrappedEarnings({
    ...args,
    ppsData,
    metadata: context.vaultMetadata,
    userAddress: context.address
  })
  const pps = vaults.flatMap((vault) => {
    const result = heldPpsPerformance(
      vault,
      index,
      [start - 1, ...args.timestamps],
      (timestamp) =>
        resolveNestedVaultValuation({
          chainId: vault.chainId,
          vaultAddress: vault.address,
          vaultMetadata: context.vaultMetadata,
          ppsData,
          timestamp,
          requirePriorObservation: true
        }).pricePerShare
    )
    return result ? [result] : []
  })
  return {
    vaultCount: vaults.length,
    pps: {
      covered: pps.length,
      excluded: excludedVaults(vaults, pps),
      winner: bestVaultByPps(pps, await args.balances)
    },
    earnings: await earnings
  }
}
