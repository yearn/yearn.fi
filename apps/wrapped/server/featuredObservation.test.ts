import { checkedObservation } from '@wrapped/lib/featuredVault'
import { closingObservation } from '@wrapped/server/featuredObservation'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())
it('selects the last completed UTC date and stops at the year boundary', async () => {
  const time = Date.UTC(2026, 11, 31) / 1000
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json([
        { time: time + 86400, value: '42', component: 'humanized' },
        { time, value: '1127000000', component: 'raw' },
        { time, value: '1.129043', component: 'humanized' }
      ])
    )
  )
  await expect(closingObservation(new Date('2027-02-02Z'))).resolves.toEqual({ date: '2026-12-31', pps: 1.129043 })
})
it('uses the dated observation only when it is current', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Kong offline')))
  await expect(closingObservation(new Date('2026-12-02Z'))).resolves.toEqual(checkedObservation)
  await expect(closingObservation(new Date('2026-12-03Z'))).rejects.toThrow('Kong offline')
})
