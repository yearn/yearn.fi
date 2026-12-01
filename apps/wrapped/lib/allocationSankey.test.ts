import {
  exampleRebalances,
  portfolioSankeyFrames,
  portfolioSankeyTimeline,
  sankeyLegs
} from '@wrapped/lib/allocationSankey'
import { expect, it } from 'vitest'

it('keeps each observed dollar on both sides of the Sankey after grouping smaller vaults', () => {
  const vaults = Array.from({ length: 8 }, (_, index) => ({
    address: `0x${String(index + 1).padStart(40, '0')}`,
    chainId: index + 1,
    label: 'USDC',
    usd: index + 1
  }))
  const [frame] = portfolioSankeyFrames([{ date: '2026-06-30', complete: true, totalUsd: 36, vaults }], [])
  expect(frame?.links.reduce((sum, link) => sum + link.usd, 0)).toBe(36)
  expect(new Set(frame?.links.map((link) => link.nodes[1])).size).toBe(4)
  expect(new Set(frame?.links.map((link) => link.nodes[2])).size).toBe(6)
  const sum = (leg: 0 | 1) =>
    [...sankeyLegs(frame?.links ?? [], leg).values()].reduce((total, link) => total + link.usd, 0)
  expect(sum(0)).toBe(36)
  expect(sum(1)).toBe(36)
})

it('keeps each network and vault address separate across dates and preserves missing coverage', () => {
  const address = '0x1111111111111111111111111111111111111111'
  const vault = { address, label: 'USDC', chainId: 1, usd: 200 }
  const timeline = portfolioSankeyTimeline(
    [
      { date: '2026-11-29', complete: true, totalUsd: 300, vaults: [{ ...vault, usd: 300 }] },
      { date: '2026-06-30', complete: false, totalUsd: null, vaults: [vault] },
      { date: '2025-12-31', complete: true, totalUsd: 250, vaults: [vault, { ...vault, chainId: 8453, usd: 50 }] }
    ],
    [
      { id: 1, name: 'Ethereum' },
      { id: 8453, name: 'Base' }
    ]
  )
  expect(timeline.series.map(({ label }) => label)).toEqual(['USDC · Ethereum', 'USDC · Base'])
  expect(timeline.columns.map(({ total }) => total)).toEqual([250, null, 300])
  expect(timeline.columns.map(({ values }) => [...values.values()])).toEqual([[200, 50], [], [300]])
})

it('keeps unavailable snapshots distinct from an empty portfolio and balances each fictional rebalance', () => {
  const frames = portfolioSankeyFrames(
    [
      { date: '2026-06-30', complete: false, totalUsd: null, vaults: [] },
      { date: '2025-12-31', complete: true, totalUsd: 0, vaults: [] }
    ],
    []
  )
  expect(frames.map((frame) => frame.total)).toEqual([0, null])
  expect(frames.every((frame) => frame.links.length === 0)).toBe(true)
  expect(exampleRebalances.every((frame) => frame.links.reduce((sum, link) => sum + link.usd, 0) === frame.total)).toBe(
    true
  )
})
