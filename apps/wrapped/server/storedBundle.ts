import { createHash } from 'node:crypto'
import { bundleRecapFacts } from '@wrapped/server/bundleRecapFacts'
import { bundleReplayMarketSchema } from '@wrapped/server/bundleReplayInputs'
import { replayStoredBundle } from '@wrapped/server/replayStoredBundle'
import { loadStoredStories, loadStoredStory, type TStoredStory } from '@wrapped/server/storedRecap'
import {
  bestVaultByPps,
  type TLivePerformance,
  type TVaultIdentity,
  type TWrapped,
  type TWrappedGovernance,
  type TWrappedHighlights,
  type TWrappedVaultResults,
  wrappedBundleStorySchema
} from '@yearn/wrapped-contract'

const keyOf = ({ chainId, address }: { chainId: number; address: string }) => `${chainId}:${address}`
const sum = (values: (number | null | undefined)[]) =>
  values.every((value) => value != null) ? values.reduce<number>((total, value) => total + value!, 0) : null

export function mergeVaultResults(
  records: TStoredStory[],
  vaults: TWrapped['vaults'],
  identities: Map<string, TVaultIdentity>,
  families: TLivePerformance['families'],
  vaultBalances: TWrappedHighlights['vaultBalances'],
  replayedEarnings?: TWrappedVaultResults['earnings']
): TWrappedVaultResults {
  const histories = (replayedEarnings ? [] : records).map(({ payload }) => {
    const history = payload.highlights?.vaultResults?.earnings.history
    const dateIndexes = new Map<string, number>()
    history?.dates.forEach((date, index) => {
      if (!dateIndexes.has(date)) dateIndexes.set(date, index)
    })
    return {
      held: new Set(payload.vaults.map(keyOf)),
      dateIndexes,
      values: new Map(history?.vaults.map((vault) => [keyOf(vault), vault.values]))
    }
  })
  const dates = [...new Set(histories.flatMap(({ dateIndexes }) => [...dateIndexes.keys()]))].sort()
  const label = (vault: { chainId: number; address: string; label: string }) =>
    identities.get(keyOf(vault))?.name ?? vault.label
  const available = vaults.flatMap((vault) => {
    const key = keyOf(vault)
    const holders = histories.filter(({ held }) => held.has(key))
    if (!holders.length || holders.some(({ values }) => !values.has(key))) return []
    const series = holders.map(({ dateIndexes, values }) => ({ dateIndexes, values: values.get(key)! }))
    const values = dates.map((date) =>
      sum(
        series.map(({ dateIndexes, values }) => {
          const index = dateIndexes.get(date)
          return index === undefined ? undefined : values[index]
        })
      )
    )
    const usd = values.at(-1)
    return usd == null ? [] : [{ chainId: vault.chainId, address: vault.address, label: label(vault), values, usd }]
  })
  const bestEarnings = available.toSorted((a, b) => b.usd - a.usd)[0]
  const pps = families.flatMap((vault) =>
    vault.returnPct === null || !vault.points.length
      ? []
      : [
          {
            chainId: vault.chainId,
            address: vault.address,
            label: label(vault),
            pct: vault.returnPct,
            points: vault.points
          }
        ]
  )
  const bestPps = bestVaultByPps(pps, vaultBalances)
  const omissions = (covered: { chainId: number; address: string }[]) =>
    vaults
      .filter((vault) => !covered.some((entry) => keyOf(entry) === keyOf(vault)))
      .map((vault) => ({
        chainId: vault.chainId,
        address: vault.address,
        label: label(vault)
      }))
  return {
    vaultCount: vaults.length,
    pps: { covered: pps.length, excluded: omissions(pps), winner: bestPps },
    earnings: replayedEarnings
      ? {
          ...replayedEarnings,
          excluded: replayedEarnings.excluded?.map((vault) => ({ ...vault, label: label(vault) })),
          winner: replayedEarnings.winner ? { ...replayedEarnings.winner, label: label(replayedEarnings.winner) } : null
        }
      : {
          covered: available.length,
          excluded: omissions(available),
          totalUsd: available.length ? available.reduce((total, vault) => total + vault.usd, 0) : null,
          ...(available.length
            ? {
                history: {
                  dates,
                  vaults: available.map(({ chainId, address, values }) => ({ chainId, address, values }))
                }
              }
            : {}),
          winner: bestEarnings
            ? {
                chainId: bestEarnings.chainId,
                address: bestEarnings.address,
                label: bestEarnings.label,
                usd: bestEarnings.usd,
                points: dates.map((date, index) => ({ date, value: bestEarnings.values[index] ?? null }))
              }
            : null
        }
  }
}

function mergeGovernance(records: TStoredStory[]): TWrappedGovernance | undefined {
  const data = records.flatMap(({ payload }) => (payload.highlights?.governance ? [payload.highlights.governance] : []))
  if (!data.length) return undefined
  const symbols = [...new Set(data.flatMap((member) => member.symbols))]
  const dates = [...new Set(data.flatMap((member) => member.snapshots.map(({ date }) => date)))].sort()
  const ballots = data.some((member) => member.ballots === null)
    ? null
    : [
        ...new Map(
          data.flatMap((member) =>
            (member.ballots ?? []).map(
              (ballot) => [[ballot.tx, ballot.deployment, ballot.wallet, ballot.proposal].join(':'), ballot] as const
            )
          )
        ).values()
      ].sort((a, b) => b.timestamp - a.timestamp)
  const claimed = sum(data.map((member) => member.rewardBreakdown?.claimed))
  const unclaimed = sum(data.map((member) => member.rewardBreakdown?.unclaimed))
  return {
    symbols,
    snapshots: dates.map((date) => ({
      date,
      values: symbols.map((symbol) =>
        sum(
          data.map((member) => {
            const index = member.symbols.indexOf(symbol)
            return index < 0 ? 0 : member.snapshots.find((point) => point.date === date)?.values[index]
          })
        )
      )
    })),
    rewards: sum(data.map((member) => member.rewards)),
    rewardSharePriceUsd: data.find((member) => member.rewardSharePriceUsd != null)?.rewardSharePriceUsd,
    ...(claimed !== null && unclaimed !== null ? { rewardBreakdown: { claimed, unclaimed } } : {}),
    ballots
  }
}

export async function loadStoredBundle(addresses: string[], request: Request, timeZone?: string) {
  if (addresses.length === 1) {
    const story = await loadStoredStory(addresses[0]!, request, timeZone)
    if (!story) return null
    const bundleFacts = bundleRecapFacts([story], 1)
    return wrappedBundleStorySchema.parse({
      ...story,
      payload: { ...story.payload, addresses },
      ...(bundleFacts ? { bundleFacts } : {})
    })
  }

  const records = (await loadStoredStories(addresses, request)).filter(
    (record): record is TStoredStory => record !== null
  )
  const first = records[0]
  if (!first) return null
  if (records.some(({ replay }) => !replay)) throw Error('The snapshot is missing bundle replay inputs')

  const through = first.payload.period.end
  const bundleFacts = bundleRecapFacts(records, addresses.length)
  const { digest, market } = first.replay!
  const packed = bundleReplayMarketSchema.parse(market)
  if (packed.through !== through || packed.digest !== digest) throw Error('Market inputs do not match the snapshot')
  const address = 'bundle-growth:v1:' + createHash('sha256').update(addresses.join(',')).digest('hex')
  const replay = await replayStoredBundle(
    address,
    addresses,
    records.map(({ payload, replay }) => ({
      address: payload.address,
      wallet: replay!.wallet
    })),
    packed.market,
    through,
    timeZone,
    packed.earningsMethod === 'wrapped-api' && records.some(({ snapshotStory }) => !snapshotStory?.insights.dust)
  )
  const seen = new Map(
    records.flatMap(({ identities }) => identities.map((identity) => [keyOf(identity), identity] as const))
  )
  const chains = [
    ...new Map(
      records.flatMap(({ payload }) => payload.coverage.chains.map((chain) => [chain.id, chain] as const))
    ).values()
  ]
  const issues = [
    ...new Set([
      ...records.flatMap(({ payload }) => payload.coverage.issues),
      ...(records.length < addresses.length
        ? [`The snapshot includes records for ${records.length} of ${addresses.length} wallets.`]
        : []),
      ...(!replay.portfolioReturn.isComplete && replay.vaults.length
        ? ['Some frozen vault activity or valuations are unavailable for the pooled return.']
        : [])
    ])
  ].slice(0, 200)

  return wrappedBundleStorySchema.parse({
    payload: {
      ...first.payload,
      address,
      addresses,
      source: 'wrapped-snapshot',
      coverage: { chains, issues, isComplete: issues.length === 0 },
      vaults: replay.vaults,
      firstActivity: records.reduce<number | null>(
        (earliest, { payload }) =>
          payload.firstActivity === null ? earliest : Math.min(earliest ?? Infinity, payload.firstActivity),
        null
      ),
      return: replay.portfolioReturn,
      activity: replay.activity,
      highlights: {
        governance: mergeGovernance(records),
        vaultResults: mergeVaultResults(
          records,
          replay.vaults,
          seen,
          replay.families,
          replay.vaultBalances,
          replay.earnings
        ),
        vaultBalances: replay.vaultBalances,
        depositChains: [],
        chainBalances: [],
        goTo: null
      }
    },
    identities: [...seen.values()],
    performance: {
      ...first.performance,
      address,
      balance: [],
      snapshots: [],
      families: replay.families,
      issues
    },
    ...(bundleFacts ? { bundleFacts } : {})
  })
}
