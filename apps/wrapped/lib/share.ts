import { cardIds, dateRange, pct, type TCard, type TCardId, type TDeck, type TFact } from '@wrapped/lib/cards'
import { featuredVault } from '@wrapped/lib/featuredVault'
import { dollars } from '@wrapped/lib/highlights'
import { formatActivityHour, monthName } from '@wrapped/lib/monthlyActivity'
import { personas, type TPersona } from '@wrapped/lib/persona'

export const modes = { pct: 'Percent only', usd: 'Dollars', hidden: 'Hidden' } as const
export type TMode = keyof typeof modes
export type TFormat = 'square' | 'story'
export const safeEns = (s: string) => s.length <= 200 && s.includes('.') && !/[\s/?#%$]|0x[\da-f]{6}/i.test(s)
export const displayMode = (value: string | null): TMode => (value === 'usd' || value === 'hidden' ? value : 'pct')
export const asCard = (s: string | null): TCardId => cardIds.find((id) => id === s) ?? 'identity'
// Only selected, typed fields cross the public URL boundary. Never serialize a recap or arbitrary card copy.
export function shareParams(card: TCard, deck: TDeck, mode: TMode) {
  const params = new URLSearchParams({ card: card.id, m: mode, end: deck.end })
  const put = (key: string, v: string | number | undefined | null) => {
    if (v != null) {
      const clean = key === 'vault' || key === 'go' ? safeVaultLabel(String(v)) : String(v)
      if (clean) params.set(key, clean)
    }
  }
  const id = card.id
  if (['persona', 'earned', 'growth', 'mvp', 'summary'].includes(id)) put('p', deck.persona.name)
  if (id === 'persona') put('go', deck.goTo)
  if (id === 'persona')
    deck.persona.traits.forEach((t) => {
      params.append('t', t)
    })
  if (id === 'vaults' || id === 'summary') {
    put('v', deck.vaults)
    put('c', deck.chains)
  }
  if (id === 'vaults') put('k', deck.holding)
  if (id === 'summary' || id === 'loyalty') {
    put('days', deck.hold)
    if (id === 'loyalty') put('vault', deck.longest?.label)
  }
  if (id === 'summary' || id === 'mvp') put('vault', deck.winner?.label)
  if (id === 'growth' && deck.usd === undefined) put('neutral', 1)
  if (id === 'rhythm') {
    put('month', deck.month)
    put('hour', deck.hour)
    put('moves', deck.moves)
  }
  if (['earned', 'growth', 'mvp', 'summary'].includes(id)) {
    if (mode === 'usd') put('usd', id === 'mvp' ? card.usd : deck.usd)
    if (mode === 'pct' || (mode === 'usd' && id === 'mvp')) {
      const rate = id === 'mvp' ? card.pct : deck.pct
      if (id !== 'summary' || (rate != null && rate >= 0)) put('pct', rate)
    }
  }
  const coverage = card.note?.match(/^Based on (\d+) of (\d+) vaults$/)
  if (coverage) params.set('coverage', coverage[1] + '/' + coverage[2])
  return params
}
export const safeVaultLabel = (value: string | null) =>
  value &&
  /^[\p{L}\p{N} ._()+/–-]{1,64}$/u.test(value) &&
  !/0x[\da-f]{4}|\d[,.]\d{2}\b|\d\s*(?:dollars|usd|percent)\b/i.test(value)
    ? value
    : undefined
export function shareCopy(params: URLSearchParams, verifiedName?: string) {
  const id = asCard(params.get('card')),
    mode = displayMode(params.get('m'))
  const num = (k: string, min: number, max: number, integer = false) => {
    const raw = params.get(k)
    if (!raw || raw.length > 24 || !/^-?\d+(?:\.\d+)?$/.test(raw)) return undefined
    const n = Number(raw)
    return n >= min && n <= max && (!integer || Number.isInteger(n)) ? n : undefined
  }
  const count = (k: string, max = 1e6) => num(k, 0, max, true)
  const persona = Object.keys(personas).find((p) => p === params.get('p')) as TPersona | undefined
  const end = params.get('end') ?? ''
  const validDate =
    /^2026-\d{2}-\d{2}$/.test(end) && Number.isFinite(Date.parse(end)) && new Date(end).toISOString().startsWith(end)
  const range = validDate ? dateRange(end) : ''
  const goTo = safeVaultLabel(params.get('go'))
  const traits = params
    .getAll('t')
    .filter((t) => Object.hasOwn(personas, t))
    .slice(0, 2)
  const usd = mode === 'usd' ? num('usd', 0, 1e16) : undefined
  const rate = mode !== 'hidden' ? num('pct', -1e6, 1e8) : undefined
  const amount = usd !== undefined ? dollars(usd) : rate !== undefined ? pct(rate) : undefined
  const vault = safeVaultLabel(params.get('vault')),
    days = count('days', 365),
    vaults = count('v'),
    chains = count('c', 100)
  const period = 'Your 2026 in Yearn' + (range ? ' · ' + range : '')
  const fallback = persona ? personas[persona] : 'Your year in Yearn vaults.'
  const facts: TFact[] = []
  const fact = (label: string, value?: string | number) => {
    if (value !== undefined) facts.push({ label, value: String(value) })
  }
  const text = (): [string, string] => {
    switch (id) {
      case 'identity':
        return [verifiedName ? 'Hello ' + verifiedName : 'Hello, Yearn Explorer', period]
      case 'governance-balances':
        return ['My governance positions', period]
      case 'governance-rewards':
        return ['My governance rewards', period]
      case 'governance-votes':
        return ['My Yearn proposal votes', period]
      case 'vaults':
        return [
          vaults !== undefined && chains !== undefined
            ? vaults + ' vault' + (vaults === 1 ? '' : 's') + '. ' + chains + ' chain' + (chains === 1 ? '' : 's') + '.'
            : 'My Yearn vaults',
          count('k') !== undefined ? count('k') + ' still working for you.' : period
        ]
      case 'earned':
        return [
          usd !== undefined ? 'I earned ' + amount : amount ? 'My return: ' + amount : (persona ?? 'My Yearn story'),
          usd !== undefined && validDate
            ? usd < 10
              ? 'That’s ' +
                Math.floor(usd / 4) +
                ' ' +
                (Math.floor(usd / 4) === 1 ? 'coffee' : 'coffees') +
                ' my vaults bought me.'
              : usd <= 1000
                ? 'About ' +
                  dollars(usd / (1 + (Date.parse(end) - Date.UTC(2026, 0, 1)) / 86400000)) +
                  ' a day, earned while I slept.'
                : amount + ' I didn’t have to work for.'
            : fallback
        ]
      case 'growth':
        return [params.get('neutral') === '1' ? 'My earnings over time' : 'How it grew', amount ?? persona ?? period]
      case 'mvp':
        return [
          vault ? 'My MVP: ' + vault : 'My MVP vault',
          [usd !== undefined ? 'Earned ' + dollars(usd) : '', rate !== undefined ? pct(rate) + ' while I held it' : '']
            .filter(Boolean)
            .join(' · ') ||
            persona ||
            period
        ]
      case 'loyalty':
        return [days && vault ? days + ' days with ' + vault : 'My longest hold', 'No panic. Just compounding.']
      case 'rhythm': {
        const month = params.get('month') ?? '',
          hour = count('hour', 23)
        return [
          /^2026-(0[1-9]|1[0-2])$/.test(month) ? 'Busiest month: ' + monthName(month, 'long') : 'My Yearn rhythm',
          hour !== undefined
            ? 'Favourite hour: ' + formatActivityHour(hour)
            : count('moves') !== undefined
              ? count('moves') + ' moves this year.'
              : period
        ]
      }
      case 'persona':
        return [persona ? 'I’m a ' + persona : 'My Yearn persona', fallback]
      case 'summary':
        fact('Persona', persona)
        if (usd !== undefined) fact('Earned', dollars(usd))
        else if (rate !== undefined && rate >= 0) fact('Return', pct(rate))
        fact('MVP', vault)
        if (days) fact('Longest hold', days + ' days')
        fact('Vaults', vaults)
        fact('Chains', chains)
        return ['My Yearn 2026', persona ? personas[persona] : period]
      case 'empty':
        return ['No Yearn moves in 2026', 'My next chapter starts here.']
      case 'missed':
        return [
          'Here’s what you missed',
          mode === 'hidden'
            ? featuredVault.name + ' · A year in the vault.'
            : featuredVault.name +
              ' · ' +
              featuredVault.returnPct.toFixed(2) +
              '% past return (' +
              featuredVault.apyPct.toFixed(2) +
              '% annualized).'
        ]
      case 'start':
        return ['Start your 2027 story', 'Explore Yearn vaults.']
    }
  }
  const [title, line] = text()
  const counts = params.get('coverage')?.match(/^(\d{1,6})\/(\d{1,6})$/)
  const coverage =
    counts && Number(counts[1]) < Number(counts[2])
      ? 'Based on ' + counts[1] + ' of ' + counts[2] + ' vaults'
      : undefined
  return { id, title, line, range, facts, persona, traits, mode, goTo, coverage }
}
export type TShareCopy = ReturnType<typeof shareCopy>
