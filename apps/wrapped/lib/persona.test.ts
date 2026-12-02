import { buildDeck } from '@wrapped/lib/cards'
import { demo } from '@wrapped/lib/demo'
import { getPersona, periodDays, type TPersona } from '@wrapped/lib/persona'
import { shareCopy, shareParams } from '@wrapped/lib/share'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import type { TWrapped } from '@yearn/wrapped-contract'
import { expect, it } from 'vitest'

function base() {
  const d = structuredClone(demo)
  d.vaults = [{ ...d.vaults[0]!, longestStreakDays: 0, stillHolding: false }]
  d.activity.deposits = 3
  d.activity.withdrawals = 0
  d.activity.localHours = undefined
  return d
}
const atHour = (d: TWrapped, h: number) => {
  d.activity.localHours = { timeZone: 'UTC', counts: Array.from({ length: 24 }, (_, i) => (i === h ? 5 : 0)) }
}
const cases: Array<[TPersona, (d: TWrapped) => void]> = [
  [
    'Diamond Hands',
    (d) => {
      d.vaults[0]!.longestStreakDays = 0.8 * periodDays(d.period)
    }
  ],
  [
    'Chain Hopper',
    (d) => {
      d.coverage.chains.push({ id: 10, name: 'Optimism' })
    }
  ],
  [
    'Vault Collector',
    (d) => {
      d.vaults = Array.from({ length: 6 }, () => d.vaults[0]!)
    }
  ],
  ['Night Owl', (d) => atHour(d, 4)],
  ['Early Bird', (d) => atHour(d, 5)],
  [
    'Active Allocator',
    (d) => {
      d.activity.deposits = 10
      d.activity.withdrawals = 10
    }
  ],
  [
    'Set & Forget',
    (d) => {
      d.activity.deposits = 2
      d.vaults[0]!.stillHolding = true
    }
  ],
  ['Yearn Explorer', () => {}]
]
it.each(cases)('selects %s', (name, setup) => {
  const d = base()
  setup(d)
  expect(getPersona(d).name).toBe(name)
  const deck = buildDeck(d),
    card = deck.cards.find((c) => c.id === 'persona')!
  const article = name === 'Early Bird' || name === 'Active Allocator' ? 'an' : 'a'
  expect(card.title).toBe('You are ' + article + ' ' + name)
  expect(shareCopy(shareParams(card, deck, 'hidden')).title).toBe('I’m ' + article + ' ' + name)
})
it('uses chain and address for stablecoin identities and includes unknowns in the denominator', () => {
  const d = base(),
    v = d.vaults[0]!,
    identity = { ...vaultIdentity(v, null), assetSymbol: 'usdc' }
  expect(getPersona(d, [identity]).name).toBe('Stable Farmer')
  const deck = buildDeck(d, { vaultData: { identities: [identity], images: {} } }),
    card = deck.cards.find((c) => c.id === 'persona')!
  expect(card.title).toBe('You are a Stable Farmer')
  expect(shareCopy(shareParams(card, deck, 'hidden')).title).toBe('I’m a Stable Farmer')
  d.vaults.push({ ...v, chainId: 10 })
  expect(getPersona(d, [identity]).name).toBe('Yearn Explorer')
})
it('picks the first three matched rules; ignores incomplete streaks and quiet hours', () => {
  const d = base()
  cases.slice(0, 4).forEach(([, setup]) => {
    setup(d)
  })
  expect(getPersona(d)).toEqual({ name: 'Diamond Hands', traits: ['Chain Hopper', 'Vault Collector'] })
  const quiet = base()
  atHour(quiet, 0)
  quiet.vaults[0]!.isComplete = false
  quiet.vaults[0]!.longestStreakDays = 320
  quiet.activity.monthly = [{ month: '2026-01', count: 4 }]
  expect(getPersona(quiet)).toEqual({ name: 'Yearn Explorer', traits: [] })
})
