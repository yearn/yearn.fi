import type { TPortfolioBreakdownResponse, TPortfolioBreakdownVault } from '@pages/portfolio/types/api'
import {
  combineChartWalletBreakdowns,
  combineWalletHistory,
  combineWalletPositions,
  createBundleShareUrl,
  findBundleBySnapshot,
  parseBundleShare,
  parsePortfolioBundles,
  parseSavedPortfolio,
  parseSavedWallets,
  prependNewWallets,
  type TChartBreakdownPoint
} from '@pages/portfolio/utils/savedWalletPortfolio'
import type { Address } from 'viem'
import { describe, expect, it } from 'vitest'
import type { TCoveredHoldingsHistory } from '@/types/holdingsHistory'
import { MAX_BUNDLE_NAME_LENGTH, MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

const first = '0x1111111111111111111111111111111111111111'
const second = '0x2222222222222222222222222222222222222222'
const vaultAddress = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const day = '2026-11-16'

function snapshot(address: string, vaults: TPortfolioBreakdownVault[]): TPortfolioBreakdownResponse {
  return {
    address,
    date: day,
    version: 'all',
    timestamp: 0,
    summary: {
      totalVaults: vaults.length,
      vaultsWithShares: vaults.length,
      totalUsdValue: 0,
      missingMetadata: 0,
      missingPps: 0,
      missingPrice: 0
    },
    issues: { missingMetadata: [], missingPps: [], missingPrice: [] },
    vaults
  }
}

const vault: TPortfolioBreakdownVault = {
  chainId: 1,
  vaultAddress,
  shares: '9007199254740993',
  sharesFormatted: 0.009,
  usdValue: 12,
  pricePerShare: 1,
  tokenPrice: 1,
  metadata: { symbol: 'USDC', decimals: 18, tokenAddress: first },
  status: 'ok'
}

describe('saved wallet portfolio', () => {
  it('returns opted-in hidden positions without adding them to the settled total', () => {
    const hidden = { ...vault, vaultAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', usdValue: 42 }
    const result = combineWalletPositions([{ ...snapshot(first, [vault]), hiddenVaults: [hidden] }], day)
    expect(result.value).toBe(12)
    expect(result.rows.map(({ value }) => value)).toEqual([42, 12])
  })

  it('puts new wallets first in input order and keeps existing wallets in place', () => {
    const wallets: Address[] = [first, second]
    const another = '0x3333333333333333333333333333333333333333'
    expect(prependNewWallets(wallets, [second, vaultAddress, another, vaultAddress])).toEqual([
      vaultAddress,
      another,
      first,
      second
    ])
    expect(prependNewWallets(wallets, [second, first])).toBe(wallets)
  })

  it('round-trips the saved bundle name and addresses in a share link fragment', () => {
    const bundle = { id: 'browser-local-id', name: 'Épargne 🌱 & +', wallets: [first, second] } as const
    const url = new URL(createBundleShareUrl('https://yearn.fi', { ...bundle, wallets: [...bundle.wallets] }))
    expect(url.origin + url.pathname + url.search).toBe('https://yearn.fi/portfolio')
    expect(parseBundleShare(new URLSearchParams(url.hash.slice(1)).get('bundle') ?? '')).toEqual({
      name: bundle.name,
      wallets: bundle.wallets
    })
  })

  it('reuses only a bundle with the same name and set of addresses', () => {
    const bundle = { id: 'saved', name: 'Savings', wallets: [first, second] } as const
    const saved = { ...bundle, wallets: [...bundle.wallets] }
    expect(findBundleBySnapshot([saved], { name: bundle.name, wallets: [second, first] })).toBe(saved)
    expect(findBundleBySnapshot([saved], { name: bundle.name, wallets: [second] })).toBeUndefined()
    expect(findBundleBySnapshot([saved], { name: 'Other', wallets: saved.wallets })).toBeUndefined()
  })

  it('rejects an invalid share snapshot without dropping individual wallets', () => {
    expect(parseBundleShare('bad JSON')).toBeNull()
    expect(parseBundleShare(JSON.stringify({ version: 1, name: 'Savings', wallets: [first, 'bad'] }))).toBeNull()
    expect(parseBundleShare(JSON.stringify({ version: 2, name: 'Savings', wallets: [first] }))).toBeNull()
    expect(parseBundleShare(JSON.stringify({ version: 1, name: 'Savings', wallets: [] }))).toBeNull()
    expect(
      parseBundleShare(JSON.stringify({ version: 1, name: 'a'.repeat(MAX_BUNDLE_NAME_LENGTH + 1), wallets: [first] }))
    ).toBeNull()
    expect(
      parseBundleShare(
        JSON.stringify({ version: 1, name: 'Savings', wallets: Array(MAX_BUNDLE_WALLETS + 1).fill(first) })
      )
    ).toBeNull()
    expect(
      parseBundleShare(JSON.stringify({ version: 1, name: 'Savings', wallets: [first], extra: ' '.repeat(2048) }))
    ).toBeNull()
  })

  it('opens the old wallet list as a named bundle and retains separate saved memberships', () => {
    expect(parsePortfolioBundles(JSON.stringify([first, second, first]))).toEqual([
      { id: 'saved-wallets', name: 'Saved wallets', wallets: [first, second] }
    ])
    expect(
      parsePortfolioBundles(
        JSON.stringify([
          { id: 'long-term', name: ' Long-term ', wallets: [first, 'invalid'] },
          { id: 'research', name: 'Research', wallets: [second, second] }
        ])
      )
    ).toEqual([
      { id: 'long-term', name: 'Long-term', wallets: [first] },
      { id: 'research', name: 'Research', wallets: [second] }
    ])
  })

  it('normalizes and deduplicates stored wallets and discards invalid entries', () => {
    expect(
      parseSavedWallets(JSON.stringify([vaultAddress, '0x' + vaultAddress.slice(2).toUpperCase(), 'bad', first]))
    ).toEqual([vaultAddress, first])
    expect(parseSavedWallets('corrupted data')).toEqual([])
  })

  it('populates the wallet library from legacy bundles without changing their memberships', () => {
    const bundles = [
      { id: 'one', name: 'One', wallets: [first, second] },
      { id: 'two', name: 'Two', wallets: [second] }
    ]
    expect(parseSavedPortfolio(JSON.stringify(bundles))).toEqual({ wallets: [first, second], walletNames: {}, bundles })
    expect(parseSavedPortfolio(JSON.stringify([first]))).toEqual({
      wallets: [first],
      walletNames: {},
      bundles: [{ id: 'saved-wallets', name: 'Saved wallets', wallets: [first] }]
    })
  })

  it('keeps standalone wallets separate from bundle members, even when the library is empty', () => {
    const bundles = [{ id: 'one', name: 'One', wallets: [first] }]
    const savedPortfolio = JSON.stringify({ wallets: [second, second, 'invalid'], bundles })
    expect(parsePortfolioBundles(savedPortfolio)).toEqual(bundles)
    expect(parseSavedPortfolio(savedPortfolio)).toEqual({
      wallets: [second],
      walletNames: {},
      bundles
    })
    expect(parseSavedPortfolio(JSON.stringify({ wallets: [], bundles }))).toEqual({
      wallets: [],
      walletNames: {},
      bundles
    })
  })

  it('keeps names for saved wallets and preserves an empty bundle created by the editor', () => {
    const bundles = [{ id: 'new', name: 'New bundle', wallets: [] }]
    expect(
      parseSavedPortfolio(
        JSON.stringify({
          wallets: [vaultAddress],
          walletNames: {
            ['0x' + vaultAddress.slice(2).toUpperCase()]: ' Cold storage ',
            [first]: 'Removed wallet'
          },
          bundles
        })
      )
    ).toEqual({ wallets: [vaultAddress], walletNames: { [vaultAddress]: 'Cold storage' }, bundles })
  })

  it('combines exact shares within a chain and preserves unavailable wallet valuations', () => {
    const result = combineWalletPositions(
      [
        snapshot(first, [vault, { ...vault, chainId: 8453, usdValue: 4 }]),
        snapshot(second, [{ ...vault, usdValue: null, status: 'missing_price' }])
      ],
      day
    )

    expect(result.fullyValuedWallets).toBe(1)
    expect(result.value).toBe(16)
    expect(result.rows).toMatchObject([
      {
        chainId: 1,
        shares: 18_014_398_509_481_986n,
        value: 12,
        wallets: [
          { address: first, value: 12 },
          { address: second, value: null }
        ]
      },
      { chainId: 8453, value: 4 }
    ])
    expect(combineWalletPositions([undefined, snapshot(second, [])], day).value).toBe(0)
    expect(combineWalletPositions([undefined, undefined], day).value).toBeNull()
  })

  it('joins daily wallet values in one series and preserves the distinction between unavailable and zero', () => {
    const a: TCoveredHoldingsHistory = {
      address: first,
      denomination: 'usd',
      timeframe: '1y',
      dataPoints: [
        { date: '2026-11-13', value: 12, coverage: 'complete' },
        { date: '2026-11-14', value: 8, coverage: 'complete' },
        { date: '2026-11-15', value: null, coverage: 'unavailable' },
        { date: day, value: 0, coverage: 'complete' }
      ]
    }
    const b: TCoveredHoldingsHistory = {
      ...a,
      address: second,
      dataPoints: [
        { date: '2026-11-14', value: 2, coverage: 'partial' },
        { date: day, value: 0, coverage: 'complete' }
      ]
    }

    expect(combineWalletHistory([a, b], day)).toEqual([
      { date: '2026-11-13', value: 12 },
      { date: '2026-11-14', value: 10 },
      { date: '2026-11-15', value: null },
      { date: day, value: 0 }
    ])
  })

  it('groups chart-date holdings by chain and vault in the chart denomination', () => {
    const point: TChartBreakdownPoint = {
      date: day,
      denomination: 'eth',
      value: 0.02,
      wallets: [
        { address: first, value: 0.008, coverage: 'complete' },
        { address: second, value: 0.012, coverage: 'partial' },
        { address: vaultAddress, value: null, coverage: 'unavailable' }
      ]
    }
    const { hasMismatch, rows } = combineChartWalletBreakdowns(point, [
      {
        ...snapshot(first, [vault, { ...vault, chainId: 8453, usdValue: 4 }]),
        ethPriceUsd: 2_000,
        hiddenVaults: [{ ...vault, usdValue: 42 }]
      },
      {
        ...snapshot(second, [
          { ...vault, usdValue: 24 },
          { ...vault, chainId: 8453, usdValue: null, status: 'missing_price' }
        ]),
        ethPriceUsd: 2_000
      }
    ])

    expect(hasMismatch).toBe(false)
    expect(rows).toMatchObject([
      {
        chainId: 1,
        wallets: [
          { address: first, value: 0.006 },
          { address: second, value: 0.012 }
        ]
      },
      {
        chainId: 8453,
        value: 0.002,
        wallets: [
          { address: first, value: 0.002 },
          { address: second, value: null }
        ]
      }
    ])
    expect(rows.reduce((total, row) => total + (row.value ?? 0), 0)).toBeCloseTo(point.value)
  })

  it('excludes snapshots for the wrong date or an updated valuation', () => {
    const point: TChartBreakdownPoint = {
      date: day,
      denomination: 'usd',
      value: 24,
      wallets: [
        { address: first, value: 12, coverage: 'complete' },
        { address: second, value: 12, coverage: 'complete' }
      ]
    }
    const result = combineChartWalletBreakdowns(point, [
      { ...snapshot(first, [vault]), date: '2026-11-15' },
      snapshot(second, [{ ...vault, usdValue: 20 }])
    ])
    expect(result).toEqual({ rows: [], hasMismatch: true })
  })
})
