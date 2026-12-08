import { readShareLayout, writeShareLayout, xShareUrl } from '@wrapped/lib/shareLayout'
import { describe, expect, it } from 'vitest'

const stats = [
  { id: 'portfolio-return', label: 'Portfolio return', value: '+3.11%' },
  { id: 'longest-hold', label: 'Longest hold', value: '129 days' },
  { id: 'vault-earnings', label: 'Vault earnings', value: '$1.58' }
]

describe('share image layout links', () => {
  it('keeps the edited layout and bundle fragment in the X composer link', () => {
    const link = new URL('https://wrapped.yearn.fi/?card=summary#bundle=test')
    link.searchParams.set('poster', '1|ip|longest-hold')
    const intent = new URL(xShareUrl(link))
    expect(intent.origin + intent.pathname).toBe('https://x.com/intent/post')
    expect(intent.searchParams.get('text')).toBe('My Yearn Wrapped')
    expect(intent.searchParams.get('url')).toBe(link.href)
  })

  it('restores stat checkboxes and visibility choices, including a card without stats', () => {
    const initial = readShareLayout(null, stats)
    expect(initial.statIds).toEqual(stats.map(({ id }) => id))
    const edited = { ...initial, statIds: ['longest-hold'], identity: false }
    expect(writeShareLayout(edited)).toBe('1|p|longest-hold')
    expect(readShareLayout(writeShareLayout(edited), stats)).toEqual(edited)
    const withoutStats = { ...edited, statIds: [] }
    expect(readShareLayout(writeShareLayout(withoutStats), stats)).toEqual(withoutStats)
  })

  it('keeps available stats when some linked stats are unavailable or repeated', () => {
    expect(readShareLayout('1|p|unknown|vault-earnings|vault-earnings|longest-hold', stats)).toEqual({
      statIds: ['longest-hold', 'vault-earnings'],
      identity: false,
      persona: true
    })
  })

  it('defaults to the portfolio return and the best vaults when available', () => {
    const withVaults = [
      ...stats,
      { id: 'best-vault-return', label: 'Best vault by return', value: '+11.80%', detail: 'yvUSDC' },
      { id: 'top-vault-earnings', label: 'Best vault by USD earnings', value: '$105.24', detail: 'yvDAI' }
    ]
    expect(readShareLayout(null, withVaults).statIds).toEqual([
      'portfolio-return',
      'best-vault-return',
      'top-vault-earnings'
    ])
    expect(readShareLayout(null, withVaults.slice(0, -1)).statIds).toEqual([
      'portfolio-return',
      'best-vault-return',
      'longest-hold'
    ])
  })

  it('honors prior selections and ignores the former activity flag', () => {
    const withVaults = [
      ...stats,
      { id: 'best-vault-return', label: 'Best vault by return', value: '+11.80%' },
      { id: 'top-vault-earnings', label: 'Best vault by USD earnings', value: '$105.24' }
    ]
    expect(readShareLayout('1|ipa|best-vault-return|top-vault-earnings', withVaults)).toEqual({
      statIds: ['best-vault-return', 'top-vault-earnings'],
      identity: true,
      persona: true
    })
    const allStats = { identity: true, persona: true, statIds: withVaults.map(({ id }) => id) }
    expect(readShareLayout(writeShareLayout(allStats), withVaults)).toEqual(allStats)
    expect(
      readShareLayout('1|ipa|portfolio-return|longest-hold|vault-earnings|best-vault-return', withVaults).statIds
    ).toEqual(['portfolio-return', 'longest-hold', 'vault-earnings', 'best-vault-return'])
  })
})
