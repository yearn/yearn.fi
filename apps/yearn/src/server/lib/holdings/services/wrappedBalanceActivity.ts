import type { TWrapped } from '@yearn/wrapped-contract'
import type { VaultMetadata } from '../types'
import { classifyRecapActivity } from './activity'
import { formatAmount, toVaultKey } from './pnlShared'
import type { TRawPnlEvent } from './pnlTypes'

type FlowDay = NonNullable<TWrapped['activity']['portfolioFlowDays']>[number]
type Activity = Pick<
  Awaited<ReturnType<typeof classifyRecapActivity>>[number],
  | 'chainId'
  | 'vaultAddress'
  | 'action'
  | 'timestamp'
  | 'shares'
  | 'transferDirection'
  | 'inputAsset'
  | 'outputAsset'
  | 'assets'
>

export function summarizeBalanceActivity(events: Activity[], metadata: Map<string, VaultMetadata>): FlowDay[] {
  const days = new Map<
    string,
    { day: FlowDay; shares: Map<string, bigint>; assets: Map<string, NonNullable<FlowDay['assetFlows']>[number]> }
  >()
  events.forEach((event) => {
    const key = toVaultKey(event.chainId, event.vaultAddress)
    if (metadata.get(key)?.isHidden || event.action === 'stake' || event.action === 'unstake') return
    const date = new Date(event.timestamp * 1000).toISOString().slice(0, 10)
    const row = days.get(date) ?? {
      day: { date, deposits: 0, withdrawals: 0, swaps: 0, transfersIn: 0, transfersOut: 0, netTransfers: [] },
      shares: new Map<string, bigint>(),
      assets: new Map<string, NonNullable<FlowDay['assetFlows']>[number]>()
    }
    if (event.action === 'transfer') {
      const incoming = event.transferDirection === 'in'
      row.day[incoming ? 'transfersIn' : 'transfersOut']++
      row.shares.set(key, (row.shares.get(key) ?? 0n) + (incoming ? event.shares : -event.shares))
    } else {
      row.day[event.action === 'deposit' ? 'deposits' : event.action === 'withdraw' ? 'withdrawals' : 'swaps']++
    }
    if (event.action === 'deposit' || event.action === 'withdraw') {
      const underlying = metadata.get(key)?.token
      const routed = event.action === 'deposit' ? event.inputAsset : event.outputAsset
      const address = routed?.tokenAddress ?? underlying?.address ?? event.vaultAddress
      const symbol = routed ? (routed.tokenSymbol ?? address) : (underlying?.symbol ?? 'Unknown asset')
      const amount = routed
        ? routed.amountFormatted
        : underlying
          ? formatAmount(event.assets, underlying.decimals)
          : null
      const assetKey = `${event.action}:${toVaultKey(event.chainId, address)}`
      const existing = row.assets.get(assetKey)
      row.assets.set(assetKey, {
        action: event.action,
        chainId: event.chainId,
        address,
        symbol,
        amount: amount === null || existing?.amount === null ? null : (existing?.amount ?? 0) + amount
      })
    }
    days.set(date, row)
  })
  return [...days.values()]
    .map(({ day, shares, assets }) => ({
      ...day,
      assetFlows: [...assets.values()],
      netTransfers: [...shares].map(([key, raw]) => {
        const [chain, address] = key.split(':')
        const vault = metadata.get(key)
        return {
          chainId: Number(chain),
          address: address!,
          symbol: vault?.symbol || address!,
          amount: vault ? formatAmount(raw, vault.decimals) : null
        }
      })
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

export async function getWrappedBalanceActivity(
  events: TRawPnlEvent[],
  members: string[],
  metadata: Map<string, VaultMetadata>
) {
  const group = new Set(members)
  const classified = await Promise.all(
    members.map((member) =>
      classifyRecapActivity(
        member,
        events.filter((event) =>
          event.kind === 'transfer'
            ? (event.sender === member || event.receiver === member) &&
              !(group.has(event.sender) && group.has(event.receiver))
            : event.owner === member
        )
      )
    )
  )
  return summarizeBalanceActivity(classified.flat(), metadata)
}
