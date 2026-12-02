import { buildDeck } from '@wrapped/lib/cards'
import { demo } from '@wrapped/lib/demo'
import { shareCopy, shareParams } from '@wrapped/lib/share'
import { parseWrapped } from '@yearn/wrapped-contract'
import { describe, expect, it } from 'vitest'

describe('Wrapped deck', () => {
  it('includes governance balances, rewards and votes for a governance-only wallet', () => {
    const payload = {
      ...demo,
      vaults: [],
      activity: { ...demo.activity, monthly: [] },
      highlights: {
        ...demo.highlights!,
        governance: {
          symbols: ['stYFI'],
          snapshots: [{ date: demo.period.end, values: [2] }],
          rewards: null,
          ballots: []
        }
      }
    }
    expect(buildDeck(payload).cards.map((c) => c.id)).toEqual([
      'identity',
      'governance-balances',
      'governance-rewards',
      'governance-votes'
    ])
  })
  it('orders all nine eligible cards and uses the partial period', () => {
    const { cards, range, days } = buildDeck(demo)
    expect(cards.map((c) => c.id)).toEqual([
      'identity',
      'vaults',
      'earned',
      'growth',
      'mvp',
      'loyalty',
      'rhythm',
      'persona',
      'summary'
    ])
    expect(range).toBe('Jan 1 – Nov 16')
    expect(days).toBe(320)
    expect(cards.find((c) => c.id === 'mvp')).toMatchObject({ usd: 105.24, pct: undefined })
  })
  it('combines metrics only for the same vault', () => {
    const data = structuredClone(demo),
      r = data.highlights!.vaultResults!
    Object.assign(r.pps.winner!, { address: r.earnings.winner!.address, chainId: r.earnings.winner!.chainId })
    expect(buildDeck(data).cards.find((c) => c.id === 'mvp')?.line).toContain('+11.80%')
  })
  it.each([null, 0, -21])('handles loss or unknown earnings (%s)', (total) => {
    const data = structuredClone(demo),
      r = data.highlights!.vaultResults!
    r.earnings.totalUsd = total
    data.return.pct = -4
    const deck = buildDeck(data)
    expect(deck.cards.some((c) => c.id === 'earned')).toBe(false)
    expect(deck.cards.find((c) => c.id === 'growth')?.title).toBe('Your earnings over time')
    expect(deck.winner).toBe(r.pps.winner)
    expect(shareCopy(shareParams(deck.cards.at(-1)!, deck, 'pct')).facts.some((f) => f.value.includes('-4'))).toBe(
      false
    )
    r.pps.winner!.pct = 0
    expect(buildDeck(data).cards.some((c) => c.id === 'mvp')).toBe(false)
  })
  it('honors non-null points, complete streaks and minimum moves', () => {
    const data = structuredClone(demo)
    data.highlights = undefined
    data.vaults.forEach((v) => {
      v.isComplete = false
    })
    data.activity.monthly = [{ month: '2026-01', count: 4 }]
    expect(buildDeck(data).cards.map((c) => c.id)).toEqual(['identity', 'vaults', 'persona', 'summary'])
    const r = structuredClone(demo.highlights!)
    data.highlights = r
    r.vaultResults!.earnings.history!.vaults.forEach((v) => {
      v.values = v.values.map((_, i) => (i === 0 ? 2 : null))
    })
    expect(buildDeck(data).cards.some((c) => c.id === 'growth')).toBe(false)
  })
  it('redacts money before encoding URLs and rechecks the mode when decoding', () => {
    const deck = buildDeck(demo)
    for (const card of deck.cards) {
      const hidden = shareParams(card, deck, 'hidden')
      expect(hidden.has('usd') || hidden.has('pct')).toBe(false)
      hidden.set('usd', '184.75')
      hidden.set('pct', '7.42')
      hidden.set('name', 'spoof.eth')
      hidden.set('vault', demo.address)
      const copy = shareCopy(hidden)
      expect(JSON.stringify(copy)).not.toMatch(/\$|%|184\.75|7\.42|spoof\.eth|0x000000/)
      expect(shareParams(card, deck, 'pct').has('usd')).toBe(false)
    }
  })
  it('uses whole days on the loyalty and summary cards and their shares', () => {
    const data = structuredClone(demo)
    data.vaults.forEach((v) => {
      v.longestStreakDays = 301.4
      v.isComplete = true
    })
    const deck = buildDeck(data),
      loyalty = deck.cards.find((c) => c.id === 'loyalty')!,
      summary = deck.cards.at(-1)!
    expect(loyalty.title).toMatch(/^301 days/)
    expect(summary.facts).toContainEqual({ label: 'Longest hold', value: '301 days' })
    expect(shareCopy(shareParams(loyalty, deck, 'pct')).title).toMatch(/^301 days/)
    expect(shareCopy(shareParams(summary, deck, 'hidden')).facts).toContainEqual({
      label: 'Longest hold',
      value: '301 days'
    })
  })
  it('gives $2.50 its own line on the story and its shared copy', () => {
    const data = structuredClone(demo)
    data.highlights!.vaultResults!.earnings.totalUsd = 2.5
    const deck = buildDeck(data),
      card = deck.cards.find((c) => c.id === 'earned')!
    expect(card.line).toBe('Every dollar of yield counts.')
    expect(shareCopy(shareParams(card, deck, 'usd')).line).toBe(card.line)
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
})
