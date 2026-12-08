import { demo } from '@wrapped/test/fixtures/recap'
import { describe, expect, it } from 'vitest'
import { storyCoverage } from './coverage'

describe('story coverage', () => {
  it('names the vault, effect and affected dates while keeping known zeros covered', () => {
    const vault = demo.vaults[0]!
    const results = demo.highlights!.vaultResults!
    const dates = ['2026-01-01', '2026-01-02', '2026-01-03']
    const report = storyCoverage({
      ...demo,
      vaults: [vault],
      highlights: {
        ...demo.highlights!,
        vaultBalances: dates.map((date, i) => ({ date, vaults: [{ ...vault, usd: i ? null : 0 }] })),
        vaultResults: {
          ...results,
          earnings: { ...results.earnings, history: { dates, vaults: [{ ...vault, values: [0, null, 1] }] } }
        }
      }
    })
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({
      name: vault.label,
      chain: 'Ethereum',
      href: `https://yearn.fi/vaults/${vault.chainId}/${vault.address.toLowerCase()}`,
      effects: [
        expect.stringMatching(/^The portfolio balance .*Jan 2.*3/),
        'The earnings total is missing this vault’s earnings on Jan 2.'
      ]
    })
  })
})
