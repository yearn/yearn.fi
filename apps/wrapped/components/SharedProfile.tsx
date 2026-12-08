import { useQuery } from '@tanstack/react-query'
import { buildCards, shortAddress } from '@wrapped/lib/cards'
import { shareStats } from '@wrapped/lib/shareStats'
import type { TStoryVaultData } from '@wrapped/lib/storyData'
import { resolveEnsName } from '@yearn/wallet-ui/ens'
import type { TWrapped } from '@yearn/wrapped-contract'
import Image from 'next/image'
import Link from 'next/link'
import { isAddress } from 'viem'
import { usePublicClient } from 'wagmi'

export function SharedProfileLoading() {
  return (
    <main className="shared-profile shared-profile-loading">
      <div className="shared-profile-panel">
        <div className="shared-profile-heading">
          <div>
            <p className="shared-profile-year">Yearn Wrapped</p>
            <p className="shared-profile-persona" role="status">
              Loading profile…
            </p>
          </div>
        </div>
        <div className="shared-profile-stats" aria-hidden="true">
          {['return', 'earnings', 'hold', 'best-return', 'best-earnings'].map((stat) => (
            <div className="shared-profile-stat" key={stat} />
          ))}
        </div>
      </div>
    </main>
  )
}

export function SharedProfile({
  payload,
  vaultData,
  name,
  isDemo,
  walletLabel,
  storyHref
}: {
  payload: TWrapped
  vaultData?: TStoryVaultData
  name?: string
  isDemo: boolean
  walletLabel: string
  storyHref: string
}) {
  const wallet = !isDemo && !payload.addresses?.length && isAddress(walletLabel) ? walletLabel : undefined
  const client = usePublicClient()
  const { data: ensName } = useQuery({
    queryKey: ['wrapped-wallet-ens', wallet],
    enabled: Boolean(wallet && client),
    queryFn: () => (wallet && client ? resolveEnsName(client, wallet) : null),
    staleTime: 10 * 60 * 1000,
    retry: false
  })
  const storyLabel = wallet ? ensName || shortAddress(wallet) : walletLabel
  const cards = buildCards(
    payload,
    name,
    payload.activity.localHours,
    vaultData?.performance.balance,
    vaultData?.identities,
    vaultData?.snapshotStory,
    vaultData?.bundleFacts
  )
  const persona = cards.find(({ id }) => id === 'persona')
  const stats = shareStats(cards, payload, vaultData?.identities, isDemo)
  const identity =
    name?.trim() || (isDemo ? 'Demo wallet' : payload.addresses?.length ? walletLabel : shortAddress(walletLabel))

  return (
    <main className="shared-profile">
      <div className="shared-profile-panel">
        <header className="shared-profile-heading">
          <div>
            <p className="shared-profile-year">Yearn Wrapped {payload.period.year}</p>
            <h1>{identity}</h1>
            {persona && <p className="shared-profile-persona">{persona.value}</p>}
          </div>
          {persona?.personaArt && (
            <Image
              className="shared-profile-art"
              src={persona.personaArt}
              alt=""
              width={1200}
              height={1500}
              unoptimized
            />
          )}
        </header>
        {stats.length > 0 && (
          <dl aria-label="Wallet statistics" className="shared-profile-stats">
            {stats.map(({ id, label, value, detail, vault }) => (
              <div className="shared-profile-stat" key={id}>
                <dt>{label}</dt>
                <dd>
                  {detail && (
                    <span className="shared-profile-vault">
                      {vault?.logo && vaultData?.images[vault.logo] !== false && (
                        <Image src={vault.logo} alt="" width={32} height={32} unoptimized />
                      )}
                      {detail}
                    </span>
                  )}
                  <strong>{value}</strong>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <Link className="primary shared-profile-story" href={storyHref} title={wallet}>
        View {storyLabel} story
      </Link>
    </main>
  )
}
