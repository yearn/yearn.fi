import { expect, it } from 'vitest'
import { recapMetrics, type TMeasurement } from './launchMetrics'

const hit: TMeasurement = { cache: 'hit', start: 0, end: 100, ok: true }
const miss: TMeasurement = { cache: 'miss', start: 0, end: 90000, ok: true }
it('applies latency to cached responses and concurrency and errors to new builds', () => {
  expect(recapMetrics([hit, miss], 1, 0.01).pass).toBe(true)
  expect(recapMetrics([{ ...hit, end: 3100 }, miss], 1, 0.01).pass).toBe(false)
  expect(recapMetrics([hit, miss, { ...miss, start: 89999 }], 1, 0.01).pass).toBe(false)
  expect(recapMetrics([hit, miss, { ...miss, start: 90000, end: 95000 }], 1, 0.01).pass).toBe(true)
  expect(recapMetrics([hit, { ...miss, ok: false }], 1, 0.01).pass).toBe(false)
  expect(recapMetrics([hit, miss, { ...hit, cache: 'unknown' }], 1, 0.01).pass).toBe(false)
  expect(recapMetrics([hit], 1, 0.01).pass).toBe(false)
})
