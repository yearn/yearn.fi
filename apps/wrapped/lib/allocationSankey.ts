import type { TLivePerformance, TWrapped } from '@yearn/wrapped-contract'

type TAllocationLink = {
  nodes: readonly [string, string, string]
  usd: number
}

export type TSankeyFrame = {
  date: string
  total: number | null
  links: TAllocationLink[]
}

const vaultKey = (vault: { chainId: number; address: string }) => `${vault.chainId}:${vault.address.toLowerCase()}`
const complete = (snapshot: TLivePerformance['snapshots'][number]) =>
  snapshot.complete &&
  snapshot.totalUsd !== null &&
  snapshot.vaults.every((vault) => vault.usd !== null && vault.usd >= 0)

export function portfolioSankeyFrames(
  snapshots: TLivePerformance['snapshots'],
  chains: TWrapped['coverage']['chains']
): TSankeyFrame[] {
  const ranked = new Map<string, number>()
  const positions = snapshots.filter(complete).flatMap((snapshot) => snapshot.vaults)
  const networkValues = new Map<number, number>()
  const symbolKeys = new Map<string, Set<string>>()
  positions.forEach((vault) => {
    const id = vaultKey(vault)
    ranked.set(id, Math.max(ranked.get(id) ?? 0, vault.usd ?? 0))
    networkValues.set(vault.chainId, (networkValues.get(vault.chainId) ?? 0) + (vault.usd ?? 0))
    const symbols = symbolKeys.get(vault.label) ?? new Set<string>()
    symbols.add(id)
    symbolKeys.set(vault.label, symbols)
  })
  const featuredNetworks = new Set(
    [...networkValues]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id)
  )
  const featured = new Set(
    [...ranked]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id)
  )
  return snapshots
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .map((snapshot) => ({
      date: snapshot.date,
      total: complete(snapshot) ? snapshot.totalUsd : null,
      links: complete(snapshot)
        ? snapshot.vaults.flatMap((vault) => {
            if (vault.usd === null || vault.usd <= 0) return []
            const network = chains.find((chain) => chain.id === vault.chainId)?.name ?? `Chain ${vault.chainId}`
            const chain = featuredNetworks.has(vault.chainId)
              ? network.charAt(0).toUpperCase() + network.slice(1)
              : 'Other networks'
            const duplicate = (symbolKeys.get(vault.label)?.size ?? 0) > 1
            const label = duplicate ? `${vault.label} · ${vault.address.slice(-4)}` : vault.label
            return [
              { nodes: ['Portfolio', chain, featured.has(vaultKey(vault)) ? label : 'Other vaults'], usd: vault.usd }
            ]
          })
        : []
    }))
}

export function portfolioSankeyTimeline(
  snapshots: TLivePerformance['snapshots'],
  chains: TWrapped['coverage']['chains']
) {
  const ordered = snapshots.toSorted((a, b) => a.date.localeCompare(b.date))
  const positions = ordered.filter(complete).flatMap((snapshot) => snapshot.vaults)
  const vaults = new Map(positions.filter((vault) => vault.usd! > 0).map((vault) => [vaultKey(vault), vault]))
  const columns = ordered.map((snapshot) => {
    const values = new Map<string, number>()
    if (complete(snapshot)) {
      snapshot.vaults.forEach((vault) => {
        const id = vaultKey(vault)
        values.set(id, (values.get(id) ?? 0) + vault.usd!)
      })
    }
    return { date: snapshot.date, total: complete(snapshot) ? snapshot.totalUsd : null, values }
  })
  const series = [...vaults]
    .map(([id, vault]) => {
      const network = chains.find((chain) => chain.id === vault.chainId)?.name ?? `Chain ${vault.chainId}`
      const sameNetwork = [...vaults.values()].some(
        (other) => other.chainId === vault.chainId && other.label === vault.label && vaultKey(other) !== id
      )
      return {
        id,
        label: `${vault.label} · ${network}${sameNetwork ? ` · ${vault.address.slice(-4)}` : ''}`,
        peak: Math.max(0, ...columns.map((column) => column.values.get(id) ?? 0))
      }
    })
    .sort((a, b) => b.peak - a.peak || a.id.localeCompare(b.id))
  return { columns, series }
}

export type TSankeyTimeline = ReturnType<typeof portfolioSankeyTimeline>

type TExampleVault = 'USDC' | 'USDT' | 'DAI'
export type TSankeyCashFlow = {
  end: string
  kind: 'deposit' | 'withdrawal' | 'reallocation'
  from?: TExampleVault
  to?: TExampleVault
  usd: number
}

const examplePositions = { USDC: 600, USDT: 400, DAI: 0 }
export const exampleCashFlows: TSankeyCashFlow[] = [
  { end: '2026-06-30', kind: 'withdrawal', from: 'USDC', usd: 100 },
  { end: '2026-06-30', kind: 'deposit', to: 'DAI', usd: 200 },
  { end: '2026-06-30', kind: 'reallocation', from: 'USDT', to: 'DAI', usd: 150 },
  { end: '2026-11-29', kind: 'withdrawal', from: 'USDC', usd: 200 },
  { end: '2026-11-29', kind: 'withdrawal', from: 'DAI', usd: 100 },
  { end: '2026-11-29', kind: 'deposit', to: 'USDT', usd: 150 }
]

// This example balances by construction. The live timeline has only dated holdings.
export const exampleCashFlowTimeline: TSankeyTimeline = {
  columns: ['2025-12-31', '2026-06-30', '2026-11-29'].reduce<TSankeyTimeline['columns']>((columns, date) => {
    const values = new Map(columns.at(-1)?.values ?? Object.entries(examplePositions))
    exampleCashFlows
      .filter((flow) => flow.end === date)
      .forEach((flow) => {
        if (flow.from) values.set(flow.from, (values.get(flow.from) ?? 0) - flow.usd)
        if (flow.to) values.set(flow.to, (values.get(flow.to) ?? 0) + flow.usd)
      })
    columns.push({ date, values, total: [...values.values()].reduce((sum, balance) => sum + balance, 0) })
    return columns
  }, []),
  series: Object.entries(examplePositions).map(([id, peak]) => ({ id, label: id, peak }))
}

// Illustrative confirmed-event model. Every incoming allocation is funded by an equal withdrawal.
export const exampleRebalances: TSankeyFrame[] = [
  {
    date: '2026-02-10',
    total: 280000,
    links: [
      { nodes: ['Lending A', 'Vault idle', 'Lending B'], usd: 180000 },
      { nodes: ['Lending A', 'Vault idle', 'Treasury'], usd: 100000 }
    ]
  },
  {
    date: '2026-06-23',
    total: 420000,
    links: [
      { nodes: ['Lending B', 'Vault idle', 'Treasury'], usd: 260000 },
      { nodes: ['Credit pool', 'Vault idle', 'Lending A'], usd: 160000 }
    ]
  },
  {
    date: '2026-10-15',
    total: 310000,
    links: [
      { nodes: ['Treasury', 'Vault idle', 'Lending B'], usd: 210000 },
      { nodes: ['Treasury', 'Vault idle', 'Credit pool'], usd: 100000 }
    ]
  }
]

export function sankeyLegs(links: TAllocationLink[], leg: 0 | 1) {
  return links.reduce<Map<string, { from: string; to: string; usd: number }>>((edges, link) => {
    const from = link.nodes[leg]
    const to = link.nodes[leg + 1]!
    const id = JSON.stringify([from, to])
    edges.set(id, { from, to, usd: (edges.get(id)?.usd ?? 0) + link.usd })
    return edges
  }, new Map())
}
