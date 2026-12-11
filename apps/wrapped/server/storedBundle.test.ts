import { mergeVaultResults } from '@wrapped/server/storedBundle'
import type { TStoredStory } from '@wrapped/server/storedRecap'
import { demo } from '@wrapped/test/fixtures/recap'
import { expect, it } from 'vitest'

it('merges daily earnings for 20 wallets and 60 vaults without losing missing observations', () => {
  const dates = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2025, 11, 31 + i)).toISOString().slice(0, 10))
  const vaults = Array.from({ length: 60 }, (_, i) => ({
    ...demo.vaults[0]!,
    address: '0x' + (i + 1).toString(16).padStart(40, '0'),
    label: `Fixture vault ${i + 1}`
  }))
  const records: TStoredStory[] = Array.from({ length: 20 }, (_, member) => {
    const address = '0x' + (member + 100).toString(16).padStart(40, '0')
    const memberDates = member === 0 ? dates.filter((_, i) => i !== 10) : dates
    const highlights = demo.highlights!
    const results = highlights.vaultResults!
    return {
      payload: {
        ...demo,
        address,
        vaults,
        highlights: {
          ...highlights,
          vaultResults: {
            ...results,
            earnings: {
              ...results.earnings,
              history: {
                dates: memberDates,
                vaults: vaults.map(({ chainId, address }, i) => ({
                  chainId,
                  address,
                  values: memberDates.map((date) => (member === 0 && i === 59 && date === dates.at(-1) ? null : i + 1))
                }))
              }
            }
          }
        }
      },
      identities: [],
      performance: {
        address,
        generatedAt: demo.generatedAt,
        end: demo.period.end,
        issues: [],
        snapshots: [],
        balance: [],
        families: []
      }
    }
  })
  const started = performance.now()
  const { earnings } = mergeVaultResults(records, vaults, new Map(), [], undefined)
  expect(performance.now() - started).toBeLessThan(2000)
  expect(earnings.covered).toBe(59)
  expect(earnings.excluded).toEqual([expect.objectContaining({ address: vaults[59]?.address })])
  expect(earnings.history?.dates).toEqual(dates)
  expect(earnings.history?.vaults[0]?.values[10]).toBeNull()
  expect(earnings.history?.vaults[0]?.values[11]).toBe(20)
  expect(earnings.totalUsd).toBe(35_400)
  expect(earnings.winner).toMatchObject({ address: vaults[58]?.address, usd: 1180 })
})
