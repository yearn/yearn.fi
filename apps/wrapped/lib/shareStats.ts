import type { TCard } from '@wrapped/lib/cards'
import { formatNumber, percent } from '@wrapped/lib/experiments'
import { governancePositionCount } from '@wrapped/lib/highlights'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import type { TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'

export const portfolioReturnLabel = 'Portfolio return'
export const vaultEarningsLabel = 'Earned'

export type TShareStat = {
  id: string
  label: string
  value: string
  detail?: string
}

export function shareStats(
  cards: readonly TCard[],
  payload: TWrapped,
  identities: readonly TVaultIdentity[] = []
): TShareStat[] {
  const byId = new Map(cards.map((card) => [card.id, card]))
  const summaryFact = (label: string) => byId.get('summary')?.facts.find((fact) => fact.label === label)?.value
  const returnCard = byId.get('return')
  const partialReturn = returnCard && payload.return.partial
  const returnValue = partialReturn
    ? percent(partialReturn.pct)
    : (summaryFact(portfolioReturnLabel) ?? (returnCard?.value.endsWith('%') ? returnCard.value : undefined))
  const earningsCard = byId.get('total-earnings')
  const vaultCount = byId.get('vaults')?.value
  const governance = payload.highlights?.governance
  const positionCount = governance ? governancePositionCount(governance) : undefined
  const longestHold = byId
    .get('summary')
    ?.facts.find(({ label }) => ['Longest hold', 'Longest hold in 2026'].includes(label))

  const headlineStats = [
    {
      id: 'portfolio-return',
      label: portfolioReturnLabel,
      value: returnValue
    },
    {
      id: 'vault-earnings',
      label: vaultEarningsLabel,
      value: earningsCard?.value
    },
    { id: 'longest-hold', label: longestHold?.label ?? 'Longest hold', value: longestHold?.value },
    { id: 'vaults-held', label: vaultCount === '1' ? 'Vault held' : 'Vaults held', value: vaultCount },
    {
      id: 'governance-positions',
      label: positionCount === 1 ? 'Governance position' : 'Governance positions',
      value: positionCount === undefined ? undefined : formatNumber(positionCount)
    },
    { id: 'governance-rewards', label: 'Governance rewards', value: byId.get('governance-rewards')?.value },
    { id: 'governance-votes', label: 'Ballots cast', value: byId.get('governance-votes')?.value }
  ].filter((stat): stat is TShareStat => Boolean(stat.value?.trim()) && stat.value !== 'Unavailable')

  const topVaultStats = [
    { cardId: 'best-pps', id: 'best-vault-return', label: 'Best vault by return' },
    { cardId: 'top-earnings', id: 'top-vault-earnings', label: 'Best vault by USD earnings' }
  ].flatMap(({ cardId, id, label }) => {
    const card = byId.get(cardId)
    if (!card?.resultVault || card.value === 'Unavailable') return []
    const result = card.resultVault
    const vault =
      identities.find(
        ({ chainId, address }) => chainId === result.chainId && address.toLowerCase() === result.address.toLowerCase()
      ) ?? vaultIdentity(result, null)
    return [{ id, label, value: card.value, detail: vault.name }]
  })

  return [...headlineStats, ...topVaultStats]
}
