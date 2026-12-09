import { periodDays } from '@wrapped/lib/highlights'
import type { TRecapStory, TSnapshotStory, TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'
import { getPortfolioGrowthVaultKey } from '@yearn/wrapped-contract/growth-contributions'

type TEarlyVault = TRecapStory['earlyVaults'][number]
type TPersonaCopy = {
  art: string
  line: string
  reason: string | ((evidence: { payload: TWrapped; earlyVault?: TEarlyVault }) => string)
}

const personas = {
  'Active Allocator': {
    art: 'active-allocator',
    line: 'Always rebalancing.',
    reason: ({ payload }) => {
      const count = payload.activity.deposits + payload.activity.withdrawals
      return `You made ${count >= 40 ? '40+' : count} deposits and withdrawals this year.`
    }
  },
  'Yield Hunter': {
    art: 'yield-hunter',
    line: 'You go where the yield is.',
    reason: 'You left a vault this year and kept your money working in another.'
  },
  'Early Adopter': {
    art: 'early-adopter',
    line: 'You found vaults early.',
    reason: ({ earlyVault }) => {
      const after = earlyVault?.depositedAfter ?? 0
      const peers =
        after > 0.5 ? ', before most of its depositors' : after === 0.5 ? ', before half of its depositors' : ''
      return `You got into a vault in its first days${peers}.`
    }
  },
  'Chain Hopper': {
    art: 'chain-hopper',
    line: 'Yield has no borders.',
    reason: 'You used Yearn vaults on 3+ chains.'
  },
  'Vault Collector': {
    art: 'vault-collector',
    line: 'You tried them all.',
    reason: 'You held 6 or more vaults.'
  },
  'Steady Stacker': {
    art: 'steady-stacker',
    line: 'You kept adding.',
    reason: 'You deposited in 3 or more different months.'
  },
  'In & Out': {
    art: 'in-n-out',
    line: 'On your terms.',
    reason: ({ payload }) =>
      payload.coverage.isComplete && payload.activity.withdrawals > 0 && payload.activity.transfers === 0
        ? 'You made your moves this year and cashed out completely.'
        : 'You had vault activity this year and no vault shares recorded at the cutoff.'
  },
  'Diamond Hands': {
    art: 'diamond-hands',
    line: 'You held through everything.',
    reason: 'You held a non-stablecoin vault for most of the year and never withdrew.'
  },
  'Stable Farmer': {
    art: 'stable-farmer',
    line: 'Steady. Stable. Compounding.',
    reason: 'Most of your vaults hold stablecoins.'
  },
  'Yearn OG': {
    art: 'yearn-og',
    line: 'Here before it was cool.',
    reason: 'Your first Yearn activity was in 2021 or earlier.'
  },
  'Set & Forget': {
    art: 'set-and-forget',
    line: 'You set it. Yearn did the rest.',
    reason: "Two deposits or fewer, and you're still in."
  },
  'Yearn Explorer': {
    art: 'explorer',
    line: 'Your Yearn story has begun.',
    reason: "You don't fit one mold yet."
  }
} satisfies Record<string, TPersonaCopy>

type TPersona = keyof typeof personas
export type TWalletPersona = { name: TPersona; art: string; line: string; reason: string }
const personaArtPath = (art: string) => `/personas/${art}.svg`
export const walletPersonaArtwork = Object.entries(personas).map(([name, { art, line }]) => ({
  name,
  line,
  art: personaArtPath(art)
}))

const keyOf = ({ chainId, address }: { chainId: number; address: string }) =>
  getPortfolioGrowthVaultKey(chainId, address)
const stableSymbols = new Set([
  'USDC',
  'USDC.E',
  'USDBC',
  'USDT',
  'USDT.E',
  'USDT0',
  'DAI',
  'USDS',
  'SUSDS',
  'SDAI',
  'LUSD',
  'BOLD',
  'CRVUSD',
  'FRAX',
  'FRXUSD',
  'GHO',
  'DOLA',
  'PYUSD',
  'USDE',
  'SUSDE',
  'USDP',
  'USD0',
  'USD1',
  'USDF',
  'GUSD',
  'TUSD',
  'USDD',
  'YVUSD'
])

/** Keep the release rule order when a recap qualifies for more than one trait. */
function qualifyingPersonas(
  payload: TWrapped,
  identities: TVaultIdentity[],
  story: TRecapStory | undefined,
  hasEarlyVault: boolean
): TPersona[] {
  const { activity } = payload
  const retired = new Set(story?.retiredVaults.map(keyOf))
  const vaults = payload.vaults.filter((vault) => !(vault.stillHolding && retired.has(keyOf(vault))))
  const depositMonths = activity.monthly.filter((month) => (month.byType?.deposits ?? 0) > 0).length
  const symbols = new Map(identities.map((vault) => [keyOf(vault), vault.assetSymbol.toUpperCase()]))
  const isStable = (vault: TWrapped['vaults'][number]) => stableSymbols.has(symbols.get(keyOf(vault)) ?? '')
  const days = periodDays(payload.period)
  const firstYear = payload.firstActivity
    ? new Date(payload.firstActivity * 1000).getUTCFullYear()
    : payload.period.year
  const holdsVault = payload.vaults.some((vault) => vault.stillHolding)
  const rules: Array<[TPersona, boolean]> = [
    ['Active Allocator', activity.deposits + activity.withdrawals >= 20],
    [
      'Yield Hunter',
      activity.deposits > 0 &&
        activity.withdrawals > 0 &&
        vaults.some((vault) => !vault.stillHolding) &&
        vaults.some((vault) => vault.stillHolding)
    ],
    ['Early Adopter', hasEarlyVault || Boolean(story?.earlyVaults.length)],
    ['Chain Hopper', new Set(vaults.map((vault) => vault.chainId)).size >= 3],
    ['Vault Collector', vaults.length >= 6],
    ['Steady Stacker', depositMonths >= 3],
    ['In & Out', activity.deposits + activity.withdrawals + activity.transfers > 0 && !holdsVault],
    [
      'Diamond Hands',
      activity.withdrawals === 0 &&
        vaults.some(
          (vault) => vault.isComplete && vault.stillHolding && vault.longestStreakDays >= 0.8 * days && !isStable(vault)
        )
    ],
    ['Stable Farmer', vaults.length > 0 && vaults.filter(isStable).length / vaults.length >= 0.7],
    ['Yearn OG', firstYear <= 2021],
    ['Set & Forget', activity.deposits <= 2 && holdsVault]
  ]
  return rules.filter(([, qualifies]) => qualifies).map(([name]) => name)
}

export function walletPersonas(
  payload: TWrapped,
  identities: TVaultIdentity[],
  snapshot?: TSnapshotStory,
  bundleEarlyVault?: TEarlyVault
): [TWalletPersona, ...TWalletPersona[]] {
  const qualified = qualifyingPersonas(payload, identities, snapshot?.story, Boolean(bundleEarlyVault))
  const saved = snapshot?.presentation.utcPersona
  const primary = saved && Object.hasOwn(personas, saved) ? (saved as TPersona) : (qualified[0] ?? 'Yearn Explorer')
  const earlyVault = bundleEarlyVault ?? snapshot?.story.earlyVaults[0]
  const describe = (name: TPersona): TWalletPersona => {
    const { art, line, reason } = personas[name]
    return {
      name,
      line,
      art: personaArtPath(art),
      reason: typeof reason === 'function' ? reason({ payload, earlyVault }) : reason
    }
  }
  return [describe(primary), ...qualified.filter((name) => name !== primary).map(describe)]
}
