import { buildCards } from '@wrapped/lib/cards'
import { shareStats } from '@wrapped/lib/shareStats'
import { demo } from '@wrapped/test/fixtures/recap'
import { describe, expect, it } from 'vitest'

describe('Wrapped share stats', () => {
  it('keeps the headline stats first and offers both vault winners at their recap precision', () => {
    expect(shareStats(buildCards(demo), demo)).toEqual([
      { id: 'portfolio-return', label: 'Portfolio return', value: '+7.42%' },
      { id: 'vault-earnings', label: 'Earned', value: '$184.75' },
      { id: 'longest-hold', label: 'Longest hold in 2026', value: '320 days' },
      { id: 'vaults-held', label: 'Vaults held', value: '3' },
      {
        id: 'best-vault-return',
        label: 'Best vault by return',
        value: '+11.80%',
        detail: 'WETH'
      },
      {
        id: 'top-vault-earnings',
        label: 'Best vault by USD earnings',
        value: '$105.24',
        detail: 'USDC'
      }
    ])
  })

  it('keeps the full overlapping hold under the same stat ID', () => {
    const payload = {
      ...demo,
      vaults: demo.vaults.map((vault) => ({ ...vault, longestOverlappingStreakDays: vault.longestStreakDays + 200 }))
    }
    expect(shareStats(buildCards(payload), payload)).toContainEqual({
      id: 'longest-hold',
      label: 'Longest hold',
      value: '520 days'
    })
  })

  it('uses the matching vault identity for its display name', () => {
    const { chainId, address } = demo.highlights!.vaultResults!.pps.winner!
    const matching = {
      chainId,
      address,
      name: 'Wrapped Ether',
      assetSymbol: 'WETH',
      logo: '/matching.png',
      chainLogo: '/base.png'
    }
    const stats = shareStats(buildCards(demo), demo, [{ ...matching, chainId: 1, logo: '/other.png' }, matching])
    expect(stats.find(({ id }) => id === 'best-vault-return')).toMatchObject({
      detail: 'Wrapped Ether'
    })
  })

  it('uses standard labels when coverage is incomplete', () => {
    const results = demo.highlights!.vaultResults!
    const payload = {
      ...demo,
      highlights: {
        ...demo.highlights!,
        vaultResults: { ...results, earnings: { ...results.earnings, covered: 1 } }
      },
      return: {
        ...demo.return,
        pct: null,
        isComplete: false,
        partial: { pct: 4.33, points: demo.return.points }
      }
    }
    const stats = shareStats(buildCards(payload), payload)
    expect(stats).toContainEqual({
      id: 'portfolio-return',
      label: 'Portfolio return',
      value: '+4.33%'
    })
    expect(stats).toContainEqual({
      id: 'vault-earnings',
      label: 'Earned',
      value: '$184.75'
    })
  })

  it('uses vault count when earnings are unavailable', () => {
    const payload = { ...demo, highlights: { ...demo.highlights!, vaultResults: undefined } }
    const stats = shareStats(buildCards(payload), payload)
    expect(stats.map(({ id }) => id)).toEqual(['portfolio-return', 'longest-hold', 'vaults-held'])
    expect(stats).toContainEqual({ id: 'vaults-held', label: 'Vaults held', value: '3' })
  })

  it('omits the USD earnings option when no vault has a dollar earnings result', () => {
    const results = demo.highlights!.vaultResults!
    const payload = {
      ...demo,
      highlights: {
        ...demo.highlights!,
        vaultResults: { ...results, earnings: { ...results.earnings, winner: null } }
      }
    }
    const stats = shareStats(buildCards(payload), payload)
    expect(stats).toContainEqual({
      id: 'best-vault-return',
      label: 'Best vault by return',
      value: '+11.80%',
      detail: 'WETH'
    })
    expect(stats.some(({ id }) => id === 'top-vault-earnings')).toBe(false)
  })

  it.each([
    { values: [[2, 0, null]], expected: '1' },
    {
      values: [
        [0, 3, null],
        [2, 0, null]
      ],
      expected: '2'
    },
    { values: [[0, 0, 0]], expected: '0' },
    { values: [[0, null, null]], expected: undefined },
    { values: [], expected: undefined }
  ])('uses observed governance positions without inventing missing data ($expected)', ({ values, expected }) => {
    const governance = {
      symbols: ['stYFI', 'stYFIx', 'Migrated veYFI'],
      snapshots: values.map((values, index) => ({ date: '2026-01-0' + (index + 1), values })),
      rewards: 2,
      rewardSharePriceUsd: 10,
      ballots: []
    }
    const payload = {
      ...demo,
      vaults: [],
      activity: { ...demo.activity, monthly: [] },
      highlights: { ...demo.highlights!, governance }
    }
    const stats = shareStats(buildCards(payload), payload)
    expect(stats.find(({ id }) => id === 'governance-positions')?.value).toBe(expected)
    expect(stats.filter(({ id }) => id !== 'governance-positions').map(({ id }) => id)).toEqual([
      'governance-rewards',
      'governance-votes'
    ])
  })
})
