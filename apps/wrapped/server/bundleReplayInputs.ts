import { z } from 'zod'
import type { TRawPnlEvent } from '@/server/lib/holdings/services/pnlTypes'

const address = z.string().regex(/^0x[0-9a-f]{40}$/)
const count = z.number().int().nonnegative()
const amount = z.string().regex(/^\d+$/)
const shares = z.string().regex(/^-?\d+$/)
const series = z.record(z.string(), z.array(z.number().nullable()))
const envelope = z.object({ version: z.literal(1), through: z.iso.date(), digest: z.string() })
const token = z.object({ address, symbol: z.string(), decimals: count.max(255) })
const event = z.object({
  id: z.string(),
  chainId: count,
  vaultAddress: address,
  familyVaultAddress: address,
  isStakingVault: z.boolean(),
  blockNumber: count,
  blockTimestamp: count,
  logIndex: count,
  transactionHash: z.string(),
  transactionFrom: address,
  shares: amount.transform(BigInt),
  scopes: z.object({ address: z.boolean(), tx: z.boolean() })
})
const flow = event.extend({ owner: address, sender: address, assets: amount.transform(BigInt) })
const pnlEvent: z.ZodType<TRawPnlEvent> = z.discriminatedUnion('kind', [
  event.extend({ kind: z.literal('transfer'), sender: address, receiver: address }),
  flow.extend({ kind: z.literal('deposit') }),
  flow.extend({ kind: z.literal('withdrawal') })
])
export const bundleReplayWalletSchema = z.object({
  positions: z.array(
    z.object({
      chainId: count,
      address,
      opening: shares,
      changes: z.array(z.tuple([count, shares])),
      incomplete: z.boolean()
    })
  ),
  // Complete pre-year share deltas, including positions a member closed before January 1.
  // Those can bridge another member's opening streak in the pooled timeline.
  preYearPositionDeltas: z.array(z.tuple([count, address, count, shares.transform(BigInt)])).optional(),
  events: z.array(pnlEvent),
  activity: z.array(
    z.tuple([
      count,
      z.enum(['deposits', 'withdrawals', 'transfers', 'stakes', 'unstakes']),
      z.string(),
      address.nullable()
    ])
  )
})
export type TBundleReplayWallet = z.infer<typeof bundleReplayWalletSchema>
export const bundleReplayShardSchema = envelope.extend({ wallets: z.record(z.string(), z.unknown()) })
export const bundleReplayMarketSchema = envelope.extend({
  earningsMethod: z.literal('wrapped-api').optional(),
  market: z.object({
    pps: series,
    openingPps: z.record(z.string(), z.number().positive()).optional(),
    prices: series,
    vaults: z.array(
      z.object({
        chainId: count,
        address,
        shareSymbol: z.string().nullable(),
        shareDecimals: count.max(255).nullable(),
        asset: token.nullable(),
        isHidden: z.boolean().nullable()
      })
    )
  })
})
export type TBundleReplayMarket = z.infer<typeof bundleReplayMarketSchema>['market']
