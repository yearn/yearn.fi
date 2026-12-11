import {
  buildLocalActivityHours,
  localHourClock,
  MAX_WRAPPED_BUNDLE_WALLETS,
  wrappedBundleRequestSchema,
  wrappedSchema
} from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

describe('Wrapped external boundary', () => {
  it('caps the submitted wallet list while preserving normalization and deduplication', () => {
    const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const duplicates = Array.from({ length: MAX_WRAPPED_BUNDLE_WALLETS - 1 }, () => address)
    expect(
      wrappedBundleRequestSchema.parse({ addresses: ['0x' + address.slice(2).toUpperCase(), ...duplicates] }).addresses
    ).toEqual([address])
    expect(wrappedBundleRequestSchema.safeParse({ addresses: [address, address, ...duplicates] }).success).toBe(false)
  })
  it('rejects legacy payloads rather than silently interpreting unsafe raw integers', () => {
    expect(wrappedSchema.safeParse({ version: 1, cards: { openingShares: 10 ** 24 } }).success).toBe(false)
  })
  it('bins each event with the offset at that instant across daylight-saving changes', () => {
    const events = (
      [
        ['2026-03-08T06:30:00Z', 'deposits'],
        ['2026-03-08T07:30:00Z', 'withdrawals'],
        ['2026-11-01T05:30:00Z', 'stakes'],
        ['2026-11-01T06:30:00Z', 'unstakes']
      ] as const
    ).map(([date, type]) => ({ timestamp: Date.parse(date) / 1000, type }))
    const { counts, byType } = buildLocalActivityHours(events, localHourClock('America/New_York')!)
    expect(counts.slice(0, 5)).toEqual([0, 3, 0, 1, 0])
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(4)
    expect(byType?.[1]).toEqual({ deposits: 1, withdrawals: 0, transfers: 0, stakes: 1, unstakes: 1 })
    expect(byType?.[3]?.withdrawals).toBe(1)
  })
  it('places events within the same UTC hour into different local hours in a fractional-offset zone', () => {
    const events = ['2026-01-01T00:14:00Z', '2026-01-01T00:15:00Z'].map((date) => ({
      timestamp: Date.parse(date) / 1000,
      type: 'transfers' as const
    }))
    const { counts, byType } = buildLocalActivityHours(events, localHourClock('Asia/Kathmandu')!)
    expect(counts.slice(4, 8)).toEqual([0, 1, 1, 0])
    expect(byType?.slice(4, 8).map((hour) => hour.transfers)).toEqual([0, 1, 1, 0])
  })
})
