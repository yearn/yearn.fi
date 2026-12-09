import type { TCard } from '@wrapped/lib/cards'
import { formatNumber, percent } from '@wrapped/lib/experiments'
import { vaultIdentity } from '@wrapped/lib/vaultIdentity'
import type { TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'

export type TShareStat = {
  id: string
  label: string
  value: string
  detail?: string
  vault?: { logo: string | null; symbol: string }
}

const demoLogos = new Map([
  ['WETH', '/landing-orbit/eth.png'],
  ['USDC', '/landing-orbit/usdc.png']
])

export function shareStats(
  cards: readonly TCard[],
  payload: TWrapped,
  identities: readonly TVaultIdentity[] = [],
  isDemo = false,
  maxHeadlineStats = 3
): TShareStat[] {
  const byId = new Map(cards.map((card) => [card.id, card]))
  const summaryFact = (label: string) => byId.get('summary')?.facts.find((fact) => fact.label === label)?.value
  const returnCard = byId.get('return')
  const coveredReturn = returnCard && payload.return.partial
  const returnValue = coveredReturn
    ? percent(coveredReturn.pct)
    : (summaryFact('Portfolio return') ?? (returnCard?.value.endsWith('%') ? returnCard.value : undefined))
  const earnings = payload.highlights?.vaultResults
  const knownEarnings = earnings && earnings.earnings.covered < earnings.vaultCount
  const vaultCount = byId.get('vaults')?.value
  const governance = payload.highlights?.governance

  const headlineStats = [
    {
      id: 'portfolio-return',
      label: coveredReturn ? 'Return on covered vaults' : 'Portfolio return',
      value: returnValue
    },
    {
      id: 'vault-earnings',
      label: knownEarnings ? 'Known vault earnings' : 'Vault earnings',
      value: byId.get('total-earnings')?.value
    },
    { id: 'longest-hold', label: 'Longest hold', value: summaryFact('Longest hold') },
    { id: 'vaults-held', label: vaultCount === '1' ? 'Vault held' : 'Vaults held', value: vaultCount },
    {
      id: 'governance-positions',
      label: 'Governance positions',
      value: governance ? formatNumber(governance.symbols.length) : undefined
    },
    { id: 'governance-rewards', label: 'Governance rewards', value: byId.get('governance-rewards')?.value },
    { id: 'governance-votes', label: 'Ballots cast', value: byId.get('governance-votes')?.value }
  ]
    .filter((stat): stat is TShareStat => Boolean(stat.value?.trim()) && stat.value !== 'Unavailable')
    .slice(0, maxHeadlineStats)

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
    const logo = vault.logo ?? (isDemo ? demoLogos.get(vault.assetSymbol) : undefined) ?? null
    return [{ id, label, value: card.value, detail: vault.name, vault: { logo, symbol: vault.assetSymbol } }]
  })

  return [...headlineStats, ...topVaultStats]
}
