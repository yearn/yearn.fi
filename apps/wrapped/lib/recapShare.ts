import { walletPersonaArtwork } from '@wrapped/lib/persona'
import { portfolioReturnLabel, type TShareStat, vaultEarningsLabel } from '@wrapped/lib/shareStats'
import { normalize } from 'viem/ens'

export const shareIdPattern = /^[A-Za-z0-9_-]{16}$/
export const returnHeroIds: readonly string[] = ['portfolio-return', 'vault-earnings']
export const sharedBundleWalletLabel = 'Wallet bundle'

export function normalizedShareEnsName(name: unknown) {
  if (typeof name !== 'string' || name.length > 255 || !/\.eth$/i.test(name)) return
  try {
    return normalize(name)
  } catch {
    return undefined
  }
}

export type TRecapShareSelection = {
  wallet: string | string[]
  through: string
  persona?: string
  hero: string
  stats: (string | null)[]
  identity: 'hidden' | 'address' | { name: string }
}

type TPosterStat = Pick<TShareStat, 'id' | 'label' | 'value' | 'detail'>

export type TSharedRecap = {
  year: string
  persona?: { name: string; art: string; line: string }
  walletLabel?: string
  hero?: TPosterStat
  selected: readonly (TPosterStat | undefined)[]
  sideStats: boolean
}

const snapshotStat = ({ id, label, value, detail }: TPosterStat): TPosterStat => ({ id, label, value, detail })
const boundedText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

function readStat(value: unknown): TPosterStat | undefined {
  const row = asRecord(value)
  if (!row || !boundedText(row.id, 64) || !boundedText(row.label, 160) || !boundedText(row.value, 160)) return
  const legacyReturn = row.id === 'portfolio-return' && row.label === 'Return on covered vaults'
  return {
    id: row.id,
    label: row.id === 'vault-earnings' ? vaultEarningsLabel : legacyReturn ? portfolioReturnLabel : row.label,
    value: row.value,
    detail: boundedText(row.detail, 200) ? row.detail : undefined
  }
}

export function serializeSharedRecap({ year, persona, walletLabel, hero, selected, sideStats }: TSharedRecap): string {
  return JSON.stringify({
    version: 1,
    year,
    persona: persona?.name,
    walletLabel: walletLabel || undefined,
    hero: hero ? snapshotStat(hero) : undefined,
    stats: selected.map((stat) => (stat ? snapshotStat(stat) : null)),
    sideStats
  })
}

export function readSharedRecap(hash: string): TSharedRecap | null {
  if (hash.length > 12000) return null
  const recap = new URLSearchParams(hash.slice(1)).get('recap')
  return recap ? parseSharedRecap(recap) : null
}

export function parseSharedRecap(recap: string): TSharedRecap | null {
  if (recap.length > 12000) return null
  try {
    const data = asRecord(JSON.parse(recap))
    if (
      data?.version !== 1 ||
      typeof data.year !== 'string' ||
      !/^\d{4}$/.test(data.year) ||
      typeof data.sideStats !== 'boolean' ||
      !Array.isArray(data.stats) ||
      data.stats.length > (data.sideStats ? 2 : 3)
    )
      return null

    return {
      year: data.year,
      persona: walletPersonaArtwork.find(({ name }) => name === data.persona),
      walletLabel: boundedText(data.walletLabel, 255) ? data.walletLabel : undefined,
      hero: readStat(data.hero),
      selected: data.stats.map(readStat),
      sideStats: data.sideStats
    }
  } catch {
    return null
  }
}
