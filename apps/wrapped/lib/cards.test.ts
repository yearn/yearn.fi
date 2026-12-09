import { buildCards, isHourlyActivityCard } from '@wrapped/lib/cards'
import { chartGeometry } from '@wrapped/lib/chart'
import { renderCard } from '@wrapped/lib/export'
import { summaryPosterSvg } from '@wrapped/lib/summaryPoster'
import { demo, demoLocalActivityHours } from '@wrapped/test/fixtures/recap'
import { parseWrapped, type TRecapPresentation, type TSnapshotStory } from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

const snapshotWith = (comparisons: TRecapPresentation['comparisons'], dust = false): TSnapshotStory => ({
  insights: { population: 1000, dust, comparisonEligible: !dust, lines: [] },
  presentation: {
    comparisons,
    utcPersona: 'Yearn Explorer',
    longestHold: null,
    yearsRunning: 0,
    monthStreak: 0,
    heldFullPeriod: false,
    neverWithdrew: false,
    retiredVault: null
  },
  story: {
    ownMoves: 5,
    firstDeposit: null,
    earlyVaults: [],
    retiredVaults: [],
    longestHoldVault: null,
    missed: null,
    yearnYear: null
  }
})

const summary = (snapshot?: TSnapshotStory, forPublicImage = false, payload = demo) =>
  buildCards(payload, undefined, undefined, [], [], snapshot, undefined, { forPublicImage }).at(-1)!

describe('Wrapped summary', () => {
  it('provides the overview metrics in the single final summary slide', () => {
    const cards = buildCards(demo)
    const finalCard = cards.at(-1)
    expect(cards.filter(({ id }) => id.startsWith('summary'))).toEqual([finalCard])
    expect(finalCard).toMatchObject({
      id: 'summary',
      value: '$184.75',
      line: 'in vault earnings',
      facts: [
        { label: 'Vaults held', value: '3' },
        { label: 'Portfolio return', value: '+7.42%' },
        { label: 'Longest hold in 2026', value: '320 days' }
      ]
    })
  })

  it('uses the earnings summary for wallets with saved comparisons', () => {
    const snapshot = snapshotWith({
      growth: { kind: 'rank', metric: 'return_pct', value: 12.34, beaten: 98, population: 100, share: 0.02 }
    })
    expect(summary(snapshot)).toEqual({
      ...summary(),
      summaryPersona: expect.objectContaining({ name: 'Yearn Explorer' })
    })
    expect(summary(snapshot)).toMatchObject({ value: '$184.75', line: 'in vault earnings' })
  })

  it('uses a dollar-free summary for public previews', () => {
    const governance = { symbols: ['stYFI'], snapshots: [], rewards: 2, rewardSharePriceUsd: 10, ballots: [] }
    const governanceOnly = {
      ...demo,
      vaults: [],
      activity: { ...demo.activity, monthly: [] },
      highlights: { ...demo.highlights!, governance }
    }
    expect(summary(undefined, true)).toMatchObject({ value: '3', line: 'vaults held' })
    const publicCards = [summary(undefined, true), summary(undefined, true, governanceOnly)]
    publicCards.forEach((card) => {
      expect(summaryPosterSvg(card, 'og')).not.toContain('$')
    })
  })

  it('embeds the primary artwork in each summary poster format', () => {
    const card = summary(snapshotWith({}))
    const artwork = '<svg viewBox="0 0 1200 1500"><path d="M744 200h100"/></svg>'
    for (const format of ['slide', 'og', 'mobile'] as const) {
      const svg = summaryPosterSvg(card, format, artwork)
      expect(svg).toContain('height="100%" viewBox="0 0 1200 1500" preserveAspectRatio="xMaxYMin meet"')
      expect(svg).toContain('<path d="M744 200h100"/>')
      expect(svg).not.toContain('rx="220"')
    }
  })
})

describe('Wrapped longest hold', () => {
  it('ignores dust and labels legacy durations as recap-only', () => {
    const dust = demo.vaults[0]!
    const eligible = demo.vaults[1]!
    const snapshot = snapshotWith({
      loyalty: {
        kind: 'rank',
        metric: 'longest_hold_days_lifetime',
        value: 800,
        beaten: 90,
        population: 100,
        share: 0.1
      }
    })
    snapshot.presentation.longestHold = { days: 800, label: dust.label }
    snapshot.story.longestHoldVault = dust
    const payload = {
      ...demo,
      vaults: [dust, eligible],
      highlights: {
        ...demo.highlights!,
        vaultBalances: [
          {
            date: demo.period.start,
            vaults: [
              { chainId: dust.chainId, address: dust.address, usd: 0.099 },
              { chainId: eligible.chainId, address: eligible.address, usd: 0.1 }
            ]
          },
          { date: demo.period.end, vaults: [{ chainId: eligible.chainId, address: eligible.address, usd: 0.01 }] }
        ]
      }
    }
    const card = buildCards(payload, undefined, undefined, [], [], snapshot).find(({ id }) => id === 'loyalty')
    expect(card).toMatchObject({
      title: 'Your longest hold:',
      loyalty: { days: eligible.longestStreakDays, vault: { address: eligible.address } },
      line: 'Based on holds within the recap year only.'
    })
    expect(card?.loyalty?.period).toBeUndefined()
  })

  it('prefers a closed full streak over a longer in-year streak and an unverified lifetime rank', () => {
    const [annualWinner, other, closedWinner] = demo.vaults
    const snapshot = snapshotWith({
      loyalty: {
        kind: 'rank',
        metric: 'longest_hold_days_lifetime',
        value: 800,
        beaten: 90,
        population: 100,
        share: 0.1
      }
    })
    snapshot.presentation.longestHold = { days: 800, label: annualWinner!.label }
    snapshot.story.longestHoldVault = annualWinner!
    const payload = {
      ...demo,
      vaults: [
        { ...annualWinner!, longestOverlappingStreakDays: 320 },
        { ...other!, longestOverlappingStreakDays: 150 },
        { ...closedWinner!, longestOverlappingStreakDays: 515.8 }
      ]
    }
    const cards = buildCards(payload, undefined, undefined, [], [], snapshot)
    expect(cards.find(({ id }) => id === 'loyalty')).toMatchObject({
      loyalty: { days: 515, vault: { address: closedWinner!.address } },
      line: 'Just hanging out, compounding.'
    })
    expect(cards.at(-1)?.facts).toContainEqual({ label: 'Longest hold', value: '515 days' })
  })

  it('respects a light snapshot with no qualifying hold', () => {
    const payload = { ...demo, highlights: { ...demo.highlights!, vaultBalances: undefined } }
    const cards = buildCards(payload, undefined, undefined, [], [], snapshotWith({}, true))
    expect(cards.some(({ id }) => id === 'loyalty')).toBe(false)
  })
})

describe('Wrapped personalities', () => {
  it.each([
    ['Active Allocator', 'active-allocator'],
    ['Yield Hunter', 'yield-hunter'],
    ['Early Adopter', 'early-adopter'],
    ['Chain Hopper', 'chain-hopper'],
    ['Vault Collector', 'vault-collector'],
    ['Steady Stacker', 'steady-stacker'],
    ['In & Out', 'in-n-out'],
    ['Diamond Hands', 'diamond-hands'],
    ['Stable Farmer', 'stable-farmer'],
    ['Yearn OG', 'yearn-og'],
    ['Set & Forget', 'set-and-forget'],
    ['Yearn Explorer', 'explorer']
  ])('shows the saved %s personality without a comparison', (name, art) => {
    const snapshot = snapshotWith({}, true)
    const saved = { ...snapshot, presentation: { ...snapshot.presentation, utcPersona: name } }
    const cards = buildCards(demo, undefined, undefined, [], [], saved)
    expect(cards.at(-2)).toMatchObject({
      id: 'persona',
      value: name,
      personaArt: `/personas/${art}.svg`,
      note: expect.any(String)
    })
    const [primary, ...secondary] = cards.at(-2)!.personaTraits!
    expect(primary.name).toBe(name)
    expect(secondary.map((trait) => trait.name)).not.toContain(name)
    expect(cards.at(-1)?.id).toBe('summary')
  })

  it.each([
    [22, '22'],
    [40, '40+']
  ])('explains an Active Allocator with %s deposits and withdrawals', (count, label) => {
    const payload = { ...demo, activity: { ...demo.activity, deposits: count, withdrawals: 0 } }
    expect(buildCards(payload).find(({ id }) => id === 'persona')?.note).toBe(
      `You made ${label} deposits and withdrawals this year.`
    )
  })

  it('describes an early deposit that beat exactly half of depositors', () => {
    const snapshot = snapshotWith({})
    const saved: TSnapshotStory = {
      ...snapshot,
      presentation: { ...snapshot.presentation, utcPersona: 'Early Adopter' },
      story: {
        ...snapshot.story,
        earlyVaults: [{ ...demo.vaults[0]!, launchedAt: Date.UTC(2026, 0, 1) / 1000, day: 15, depositedAfter: 0.5 }]
      }
    }
    expect(
      buildCards(demo, undefined, undefined, [], [], saved).find(({ id }) => id === 'snapshot-early')
    ).toMatchObject({ line: '50% of depositors discovered it after you.', earlyVault: { rank: 'Top 50%' } })
    expect(buildCards(demo, undefined, undefined, [], [], saved).at(-2)?.note).toBe(
      'You got into a vault in its first days, before half of its depositors.'
    )
  })

  it('describes an In & Out wallet that only transferred shares', () => {
    const payload = {
      ...demo,
      vaults: demo.vaults.map((vault) => ({ ...vault, stillHolding: false })),
      activity: { ...demo.activity, monthly: [], deposits: 0, withdrawals: 0, transfers: 1 }
    }
    expect(buildCards(payload).find(({ id }) => id === 'persona')).toMatchObject({
      value: 'In & Out',
      line: 'On your terms.',
      note: 'You had vault activity this year and no vault shares recorded at the cutoff.'
    })
  })

  it('classifies live and pooled activity and has a fallback for sparse histories', () => {
    const payload = { ...demo, activity: { ...demo.activity, deposits: 20 } }
    const bundle = { ...payload, addresses: [demo.address, '0x' + 'b'.repeat(40)] }
    expect(buildCards(payload).at(-2)?.value).toBe('Active Allocator')
    const bundlePersona = buildCards(bundle).at(-2)
    expect(bundlePersona?.value).toBe('Active Allocator')
    expect(bundlePersona?.personaTraits?.slice(0, 2).map(({ name }) => name)).toEqual([
      'Active Allocator',
      'Yield Hunter'
    ])
    const sparse = {
      ...demo,
      firstActivity: null,
      vaults: [],
      activity: { ...demo.activity, deposits: 0, withdrawals: 0, transfers: 0, monthly: [] }
    }
    expect(buildCards(sparse).at(-2)).toMatchObject({
      id: 'persona',
      value: 'Yearn Explorer',
      personaTraits: [expect.objectContaining({ name: 'Yearn Explorer' })]
    })
  })
})

describe('Wrapped stories', () => {
  it('shows the governance section for holders, including governance-only wallets', () => {
    const governance = {
      symbols: ['stYFI'],
      snapshots: [{ date: demo.period.end, values: [2] }],
      rewards: null,
      ballots: []
    }
    const payload = { ...demo, highlights: { ...demo.highlights!, governance } }
    const section = ['governance-balances', 'governance-rewards', 'governance-votes']
    const cards = buildCards(payload)
    expect(cards.filter(({ id }) => id.startsWith('governance-')).map(({ id }) => id)).toEqual(section)
    expect(
      buildCards({ ...payload, vaults: [], activity: { ...demo.activity, monthly: [] } }).map((card) => card.id)
    ).toEqual(['identity', ...section, 'persona', 'summary'])
    expect(cards.find(({ id }) => id === 'governance-rewards')?.value).toBe('Unavailable')
    expect(cards.find(({ id }) => id === 'governance-votes')?.value).toBe('0')
  })
  it('prices governance reward shares in dollars at the cutoff', () => {
    const governance = { symbols: [], snapshots: [], rewards: 10, rewardSharePriceUsd: 1.1234, ballots: [] }
    const cards = buildCards({ ...demo, highlights: { ...demo.highlights!, governance } })
    expect(cards.find((card) => card.id === 'governance-rewards')?.value).toBe('$11.23')
  })
  it.each([
    { totalUsd: 18.44, value: '$18.44', line: 'in vault earnings' },
    { totalUsd: 0, value: '$0.00', line: 'in vault earnings' },
    { totalUsd: null, value: '3', line: 'vaults held' }
  ])('summarizes incomplete earnings coverage with total $totalUsd', ({ totalUsd, value, line }) => {
    const highlights = demo.highlights!
    const results = highlights.vaultResults!
    const vaultResults = { ...results, earnings: { ...results.earnings, covered: 1, totalUsd } }
    expect(buildCards({ ...demo, highlights: { ...highlights, vaultResults } }).at(-1)).toMatchObject({
      id: 'summary',
      value,
      line
    })
  })
  it('shows total earnings immediately after the vault carousel', () => {
    const cards = buildCards(demo)
    expect(cards.map((card) => card.id)).toEqual([
      'identity',
      'vaults',
      'total-earnings',
      'return',
      'return-breakdown',
      'balance-flows',
      'balance-breakdown',
      'best-pps',
      'top-earnings',
      'loyalty',
      'rhythm-breakdown',
      'hours',
      'highlights',
      'persona',
      'summary'
    ])
    expect(cards.find((card) => card.id === 'highlights')?.value).toBe('2 chains')
  })
  it('omits chain holdings for a single chain and preserves missing daily prices for multiple chains', () => {
    const single = { ...demo, coverage: { ...demo.coverage, chains: demo.coverage.chains.slice(0, 1) } }
    expect(buildCards(single).some(({ id }) => id === 'highlights')).toBe(false)
    const vaultBalances = [
      {
        date: demo.period.end,
        vaults: [
          { chainId: 1, address: demo.address, usd: 50 },
          { chainId: 8453, address: demo.address, usd: null }
        ]
      }
    ]
    const card = buildCards({ ...demo, highlights: { ...demo.highlights!, vaultBalances } }).find(
      ({ id }) => id === 'highlights'
    )
    expect(card?.chart).toEqual([{ label: demo.period.end, value: 50, coverage: 'partial' }])
    expect(card?.chainBreakdown?.data[0]).toMatchObject({ '1': 50, '8453': null, stackBands: { '1': [0, 50] } })
  })
  it('uses separate measures for the PPS and dollar yield winners', () => {
    const cards = buildCards(demo)
    expect(cards.find(({ id }) => id === 'best-pps')).toMatchObject({
      resultVault: { label: 'WETH' },
      value: '+11.80%'
    })
    expect(cards.find(({ id }) => id === 'top-earnings')).toMatchObject({
      resultVault: { label: 'USDC' },
      value: '$105.24'
    })
    expect(cards.find(({ id }) => id === 'top-earnings')?.chart?.at(-1)).toEqual({
      label: demo.period.end,
      value: 105.24
    })
    expect(cards.find(({ id }) => id === 'total-earnings')?.line).toBe('You earned $184.75 this year from your vaults.')
  })
  it.each([
    [null, 'Unavailable'],
    [0, '$0.00'],
    [123.45, '$123.45']
  ])('uses the cutoff balance for the headline and preserves missing dates in the chart', (value, headline) => {
    const points = [
      { date: '2026-11-14', value: 250 },
      { date: '2026-11-15', value: null },
      { date: demo.period.end, value }
    ]
    const card = buildCards(demo, undefined, undefined, points).find(({ id }) => id === 'balance-flows')
    expect(card?.value).toBe(headline)
    expect(card?.chart).toEqual(points.map(({ date, value }) => ({ label: date, value })))
  })
  it('uses local hours for the time-of-day slide and its export', () => {
    const localHours = {
      timeZone: 'Asia/Kathmandu',
      counts: Array.from({ length: 24 }, (_, hour) => (hour === 9 ? 22 : 0))
    }
    const hours = buildCards(demo, undefined, localHours).find((card) => card.id === 'hours')
    expect(hours?.value).toBe('09:00')
    expect(hours?.chart?.[9]).toEqual({ label: '09:00', value: 22 })
    expect(hours?.note).toContain(localHours.timeZone)
    expect(buildCards(demo).find((card) => card.id === 'hours')?.chart).toBeUndefined()
  })
  it('rejects identity exports even when called directly', async () => {
    await expect(renderCard(buildCards(demo).find(({ id }) => id === 'identity')!)).rejects.toThrow(
      'Identity cards cannot be exported.'
    )
  })
  it('keeps the same local totals on the stacked slide and rejects inconsistent hourly stacks', () => {
    const localHours = demoLocalActivityHours()!
    expect(parseWrapped({ ...demo, activity: { ...demo.activity, localHours } }).activity.localHours).toEqual(
      localHours
    )
    const hourlyCards = buildCards(demo, undefined, localHours).filter(({ id }) => isHourlyActivityCard(id))
    expect(hourlyCards.map(({ id }) => id)).toEqual(['hours-breakdown'])
    const [breakdown] = hourlyCards
    expect(breakdown?.activityByType?.map(({ count }) => count)).toEqual(localHours.counts)
    expect(breakdown?.activityByType?.map(({ byType }) => byType)).toEqual(localHours.byType)

    const byType = localHours.byType!.map((hour, index) => (index === 0 ? { ...hour, stakes: hour.stakes + 1 } : hour))
    expect(() =>
      parseWrapped({ ...demo, activity: { ...demo.activity, localHours: { ...localHours, byType } } })
    ).toThrow('Activity type counts must add up to each local hourly total.')
  })
  it('shares a valid contract with the holdings producer', () => {
    expect(parseWrapped(demo)).toEqual(demo)
  })
  it('accepts older monthly totals and rejects stacks that do not add up to the total', () => {
    const [first] = demo.activity.monthly
    const withMonth = (month: (typeof demo.activity.monthly)[number]) => ({
      ...demo,
      activity: { ...demo.activity, monthly: [month] }
    })
    expect(
      parseWrapped(withMonth({ month: first!.month, count: first!.count })).activity.monthly[0]?.byType
    ).toBeUndefined()
    expect(() => parseWrapped(withMonth({ ...first!, count: first!.count + 1 }))).toThrow(
      'Activity type counts must add up to the monthly total.'
    )
  })
  it('retains unavailable rather than displaying zero return and removes unverified rankings', () => {
    const cards = buildCards({
      ...demo,
      return: { ...demo.return, pct: null, isComplete: false },
      vaults: demo.vaults.map((vault) => ({ ...vault, isComplete: false }))
    })
    expect(cards.find((card) => card.id === 'return')!.value).toBe('Still a story.')
  })
  it('keeps zero and losses visible and omits addresses from exportable card models', () => {
    expect(
      buildCards({ ...demo, return: { ...demo.return, pct: 0 } }).find((card) => card.id === 'return')!.value
    ).toBe('0%')
    expect(
      buildCards({ ...demo, return: { ...demo.return, pct: -4 } }).find((card) => card.id === 'return')!.value
    ).toBe('-4%')
    const cards = buildCards(demo)
    expect(JSON.stringify(cards.filter((card) => card.id !== 'identity'))).not.toContain(demo.address)
  })
  it('uses common chart geometry for screen and exports', () => {
    const points = [
      { label: 'a', value: 100 },
      { label: 'b', value: 105 },
      { label: 'c', value: 110 }
    ]
    expect(chartGeometry(points, 800, 160).line).toBe('M0,160 L400,80 L800,0')
    expect(chartGeometry(points, 960, 140).line).toBe('M0,140 L480,70 L960,0')
  })
})
