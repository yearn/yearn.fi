import { summarizeFamilyPerformance } from '@wrapped/lib/livePerformance'
import type { TBundleReplayMarket, TBundleReplayWallet } from '@wrapped/server/bundleReplayInputs'
import { buildLocalActivityHours, emptyActivityCounts, localHourClock, type TWrapped } from '@yearn/wrapped-contract'
import { classifyIndexedRecapActivity } from '@/server/lib/holdings/services/activity'
import {
  buildPositionTimelineIndex,
  getIndexedShareBalanceAtTimestamp,
  type TPositionTimelineIndex
} from '@/server/lib/holdings/services/holdings'
import { projectBundleGrowthEvents } from '@/server/lib/holdings/services/pnlEvents'
import {
  buildProtocolReturnHistoryWithFamilies,
  buildProtocolReturnLedgers,
  materializeProtocolReturnVaults
} from '@/server/lib/holdings/services/pnlSimple'
import type { TRawPnlEvent } from '@/server/lib/holdings/services/pnlTypes'
import { getChainPrefix } from '@/server/lib/holdings/services/prices'
import { summarizeBalanceActivity } from '@/server/lib/holdings/services/wrappedBalanceActivity'
import { summarizeWrappedPositions } from '@/server/lib/holdings/services/wrappedPositions'
import { buildWrappedReturn } from '@/server/lib/holdings/services/wrappedReturn'
import { getWrappedEarnings } from '@/server/lib/holdings/services/wrappedVaultResults'
import type { VaultMetadata } from '@/server/lib/holdings/types'

const day = 86_400
const start = Date.UTC(2026, 0, 1) / 1000
const zero = '0x' + '0'.repeat(40)
const dateOf = (timestamp: number) => new Date(timestamp * 1000).toISOString().slice(0, 10)
const keyOf = ({ chainId, address }: { chainId: number; address: string }) => `${chainId}:${address}`
type TReplayMember = { address: string; wallet: TBundleReplayWallet }

function mergePositions(members: TReplayMember[]) {
  const positions = new Map<string, { opening: bigint; deltas: Map<number, bigint>; incomplete: boolean }>()
  members.forEach(({ wallet }) => {
    wallet.positions.forEach((position) => {
      const key = keyOf(position)
      const entry = positions.get(key) ?? { opening: 0n, deltas: new Map<number, bigint>(), incomplete: false }
      const opening = BigInt(position.opening)
      entry.opening += opening
      entry.incomplete ||= position.incomplete
      position.changes.reduce((previous, [timestamp, raw]) => {
        const balance = BigInt(raw)
        entry.deltas.set(timestamp, (entry.deltas.get(timestamp) ?? 0n) + balance - previous)
        return balance
      }, opening)
      positions.set(key, entry)
    })
  })
  const index: TPositionTimelineIndex = new Map(
    Array.from(positions, ([key, { opening, deltas }]) => {
      const timestamps = [start - 1]
      const balances = [opening]
      Array.from(deltas)
        .sort(([a], [b]) => a - b)
        .forEach(([timestamp, delta]) => {
          timestamps.push(timestamp)
          balances.push(balances.at(-1)! + delta)
        })
      return [key, { timestamps, balances }] as const
    })
  )
  return { index, incomplete: new Set([...positions].filter(([, value]) => value.incomplete).map(([key]) => key)) }
}

function bundleOpeningHistory(members: TReplayMember[]): TPositionTimelineIndex {
  if (members.some(({ wallet }) => !wallet.preYearPositionDeltas)) return new Map()
  const events = members.flatMap(({ wallet }) =>
    (wallet.preYearPositionDeltas ?? []).map(([chainId, vaultAddress, blockTimestamp, sharesChange]) => ({
      chainId,
      vaultAddress,
      blockNumber: 0,
      blockTimestamp,
      sharesChange
    }))
  )
  if (events.some(({ blockTimestamp }) => blockTimestamp >= start)) return new Map()
  return buildPositionTimelineIndex(events.sort((a, b) => a.blockTimestamp - b.blockTimestamp))
}

export async function replayStoredBundle(
  address: string,
  addresses: string[],
  members: TReplayMember[],
  market: TBundleReplayMarket,
  through: string,
  timeZone?: string,
  calculateEarnings = false
) {
  const end = Date.parse(through) / 1000 + day - 1
  const timestamps = Array.from({ length: (end - start + 1) / day + 1 }, (_, i) => start - 1 + i * day)
  const metadata = new Map<string, VaultMetadata>(
    market.vaults.flatMap((vault) =>
      vault.asset && vault.shareDecimals !== null
        ? [
            [
              keyOf(vault),
              {
                ...vault,
                symbol: vault.shareSymbol ?? undefined,
                token: vault.asset,
                decimals: vault.shareDecimals,
                isHidden: vault.isHidden ?? undefined,
                version: 'v3',
                category: 'stable'
              }
            ]
          ]
        : []
    )
  )
  const { index, incomplete } = mergePositions(members)
  const vaults = summarizeWrappedPositions(index, metadata, start, end, bundleOpeningHistory(members)).map((vault) =>
    incomplete.has(keyOf(vault)) ? { ...vault, isComplete: false } : vault
  )
  const wallets = new Set(addresses)
  const asSeries = (values: Record<string, (number | null)[]>, offset = 0) =>
    new Map(
      Object.entries(values).map(([key, series]) => [
        key,
        new Map(series.flatMap((value, i) => (value === null ? [] : [[timestamps[i]! + offset, value] as const])))
      ])
    )
  const ppsData = asSeries(market.pps)
  const priceData = asSeries(market.prices)
  const exitPriceData = asSeries(market.prices, -(day - 1))
  const ethPriceData = priceData.get('ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2')
  const accounting = new Set(vaults.filter((vault) => vault.isComplete).map(keyOf))
  const rawById = new Map<string, TRawPnlEvent>()
  members.forEach(({ wallet }) => {
    wallet.events.forEach((event) => {
      if (!rawById.has(event.id) || event.scopes.address) rawById.set(event.id, event)
    })
  })
  const archivedEvents = [...rawById.values()].filter(
    (event) =>
      event.blockTimestamp >= start &&
      event.blockTimestamp <= end &&
      accounting.has(keyOf({ chainId: event.chainId, address: event.familyVaultAddress }))
  )
  const trackedEvents = archivedEvents.filter((event) => !event.isStakingVault)
  if (calculateEarnings && !market.openingPps) throw Error('The snapshot is missing year-opening PPS')
  const earningsPps = calculateEarnings ? asSeries(market.pps, 1) : new Map<string, Map<number, number>>()
  Object.entries(market.openingPps ?? {}).forEach(([key, value]) => {
    earningsPps.get(key)?.set(start - 1, value)
  })
  const earnings = calculateEarnings
    ? getWrappedEarnings({
        userAddress: address,
        bundleMembers: wallets,
        events: archivedEvents,
        vaults,
        metadata,
        index,
        ppsData: earningsPps,
        frozenPrices: priceData,
        timestamps: timestamps.filter((timestamp) => timestamp === end || new Date(timestamp * 1000).getUTCDay() === 0),
        start,
        end
      })
    : undefined
  const opening = vaults.flatMap<TRawPnlEvent>((vault, i) => {
    const shares = index.get(keyOf(vault))?.balances[0] ?? 0n
    if (shares <= 0n || !accounting.has(keyOf(vault))) return []
    return [
      {
        kind: 'transfer',
        id: `opening:${i}`,
        chainId: vault.chainId,
        vaultAddress: vault.address,
        familyVaultAddress: vault.address,
        isStakingVault: false,
        blockNumber: 0,
        blockTimestamp: start - 1,
        logIndex: i,
        transactionHash: 'opening',
        transactionFrom: address,
        sender: zero,
        receiver: address,
        shares,
        scopes: { address: true, tx: true }
      }
    ]
  })
  const events = [...opening, ...projectBundleGrowthEvents(trackedEvents, wallets, address)]
  const args = { userAddress: address, events, metadata, ppsData, priceData, exitPriceData, ethPriceData }
  const final = materializeProtocolReturnVaults({
    ledgers: buildProtocolReturnLedgers(args),
    metadata,
    ppsData,
    currentTimestamp: end
  })
  const reconciled = new Set(
    final.flatMap((vault) => {
      const key = keyOf({ chainId: vault.chainId, address: vault.vaultAddress })
      return BigInt(vault.shares) === (index.get(key)?.balances.at(-1) ?? 0n) ? [key] : []
    })
  )
  const selectedVaults = final.filter(
    (vault) =>
      reconciled.has(keyOf({ chainId: vault.chainId, address: vault.vaultAddress })) &&
      vault.growthUnderlying !== null &&
      vault.baselineUnderlying > 0
  )
  const history = buildProtocolReturnHistoryWithFamilies({
    ...args,
    events: events.filter((event) =>
      reconciled.has(keyOf({ chainId: event.chainId, address: event.familyVaultAddress }))
    ),
    timestamps,
    selectedVaults
  })
  const partial = history.excludedVaultKeys.usd.size > 0 || vaults.some((vault) => !reconciled.has(keyOf(vault)))
  const summary = {
    isComplete: !partial && final.every((vault) => vault.status === 'ok'),
    growthIsPartial: { index: partial },
    totalVaults: final.length
  }
  const portfolioReturn = buildWrappedReturn(
    { dataPoints: history.dataPoints, summary },
    end,
    [...index.values()].some((position) => (position.balances[0] ?? 0n) > 0n)
  )
  const families = summarizeFamilyPerformance(
    { address, dataPoints: history.dataPoints, familySeries: history.familySeries, summary },
    through,
    portfolioReturn.baselineDate,
    Boolean(portfolioReturn.partial)
  )

  const observed = new Set<string>()
  const indexed = members.flatMap(({ wallet }) =>
    wallet.activity.flatMap(([timestamp, type, id, counterparty]) => {
      if (observed.has(id) || (counterparty && wallets.has(counterparty)) || timestamp < start || timestamp > end)
        return []
      observed.add(id)
      return [{ timestamp, type }]
    })
  )
  const monthly = Array.from({ length: Number(through.slice(5, 7)) }, (_, month) => ({
    month: `2026-${String(month + 1).padStart(2, '0')}`,
    count: 0,
    byType: emptyActivityCounts()
  }))
  const totals = emptyActivityCounts()
  const hours = Array<number>(24).fill(0)
  indexed.forEach(({ timestamp, type }) => {
    const time = new Date(timestamp * 1000)
    const month = monthly[time.getUTCMonth()]!
    month.count++
    month.byType[type]++
    totals[type]++
    hours[time.getUTCHours()]!++
  })
  const clock = timeZone ? localHourClock(timeZone) : null
  const activity: TWrapped['activity'] = {
    ...totals,
    monthly,
    hours,
    ...(clock ? { localHours: buildLocalActivityHours(indexed, clock) } : {}),
    portfolioFlowDays: summarizeBalanceActivity(
      members.flatMap(({ address: member, wallet }) =>
        classifyIndexedRecapActivity(
          member,
          wallet.events.filter(
            (event) =>
              event.blockTimestamp >= start &&
              event.blockTimestamp <= end &&
              (event.kind !== 'transfer' || !wallets.has(event.sender) || !wallets.has(event.receiver))
          )
        )
      ),
      metadata
    )
  }

  // The archived wallet charts carry at most three missing daily market observations.
  const quote = (series: (number | null)[] | undefined, i: number) =>
    series?.slice(Math.max(0, i - 3), i + 1).findLast((value) => value !== null) ?? null
  const vaultBalances = timestamps.slice(1).flatMap((timestamp, indexInYear) => {
    if (new Date(timestamp * 1000).getUTCDay() !== 0 && timestamp !== end) return []
    return [
      {
        date: dateOf(timestamp),
        vaults: vaults.flatMap(({ chainId, address: vaultAddress }) => {
          const key = keyOf({ chainId, address: vaultAddress })
          const shares = getIndexedShareBalanceAtTimestamp(index, vaultAddress, chainId, timestamp)
          if (shares <= 0n && !incomplete.has(key)) return []
          const vault = metadata.get(key)
          const rate = quote(market.pps[key], indexInYear + 1)
          const price = vault
            ? quote(market.prices[`${getChainPrefix(chainId)}:${vault.token.address}`], indexInYear + 1)
            : null
          const usd =
            !incomplete.has(key) && vault && rate !== null && price !== null
              ? (Number(shares) / 10 ** vault.decimals) * rate * price
              : null
          return [{ chainId, address: vaultAddress, usd: usd === null || !Number.isFinite(usd) ? null : usd }]
        })
      }
    ]
  })
  return { vaults, vaultBalances, families, portfolioReturn, activity, earnings: await earnings }
}
