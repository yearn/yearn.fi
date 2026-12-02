import { dateRange, type TCard, type TDeck } from '@wrapped/lib/cards'
import { featuredVault } from '@wrapped/lib/featuredVault'

const cards: TCard[] = [
  { id: 'empty', title: 'No Yearn moves in 2026', line: 'Your next chapter starts here.' },
  {
    id: 'missed',
    title: 'Here’s what you missed',
    line:
      featuredVault.name +
      ' earned ' +
      featuredVault.returnPct.toFixed(2) +
      '% over the period (' +
      featuredVault.apyPct.toFixed(2) +
      '% annualized).'
  },
  { id: 'start', title: 'Start your 2027 story', line: 'Find a vault for your next chapter.' }
]
export const emptyDeck: TDeck = {
  cards,
  breakdown: null,
  persona: { name: 'Yearn Explorer', traits: [] },
  longest: undefined,
  goTo: undefined,
  hold: 0,
  days: 0,
  winner: undefined,
  range: dateRange(featuredVault.end),
  usd: undefined,
  pct: null,
  vaults: 0,
  chains: 0,
  holding: 0,
  month: undefined,
  hour: null,
  moves: 0,
  partial: true,
  end: featuredVault.end
}
