import { buildCards } from '@wrapped/lib/cards'
import { chartGeometry } from '@wrapped/lib/chart'
import { demo, demoLocalActivityHours } from '@wrapped/lib/demo'
import { renderCard } from '@wrapped/lib/export'
import { parseWrapped } from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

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
    expect(
      buildCards(payload)
        .slice(-4, -1)
        .map((card) => card.id)
    ).toEqual(section)
    expect(
      buildCards({ ...payload, vaults: [], activity: { ...demo.activity, monthly: [] } }).map((card) => card.id)
    ).toEqual(['identity', ...section, 'summary'])
    expect(buildCards(payload).at(-3)?.value).toBe('Unavailable')
    expect(buildCards(payload).at(-2)?.value).toBe('0')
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
      'rhythm',
      'rhythm-breakdown',
      'hours',
      'hours-breakdown',
      'highlights',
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
    const card = buildCards(demo, undefined, false, undefined, points).find(({ id }) => id === 'balance-flows')
    expect(card?.value).toBe(headline)
    expect(card?.chart).toEqual(points.map(({ date, value }) => ({ label: date, value })))
  })
  it('uses local hours for the time-of-day slide and its export', () => {
    const localHours = {
      timeZone: 'Asia/Kathmandu',
      counts: Array.from({ length: 24 }, (_, hour) => (hour === 9 ? 22 : 0))
    }
    const hours = buildCards(demo, undefined, true, localHours).find((card) => card.id === 'hours')
    expect(hours?.value).toBe('09:00')
    expect(hours?.chart?.[9]).toEqual({ label: '09:00', value: 22 })
    expect(hours?.note).toContain(localHours.timeZone)
    expect(buildCards(demo).find((card) => card.id === 'hours')?.chart).toBeUndefined()
  })
  it('rejects identity exports even when called directly', async () => {
    await expect(renderCard(buildCards(demo).find(({ id }) => id === 'identity')!, true)).rejects.toThrow(
      'Identity cards cannot be exported.'
    )
  })
  it('keeps the same local totals on the stacked slide and rejects inconsistent hourly stacks', () => {
    const localHours = demoLocalActivityHours()!
    expect(parseWrapped({ ...demo, activity: { ...demo.activity, localHours } }).activity.localHours).toEqual(
      localHours
    )
    const cards = buildCards(demo, undefined, true, localHours)
    const breakdown = cards.find((card) => card.id === 'hours-breakdown')
    const hours = cards.find((card) => card.id === 'hours')
    expect(breakdown?.activityByType?.map(({ label, count }) => ({ label, value: count }))).toEqual(hours?.chart)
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
