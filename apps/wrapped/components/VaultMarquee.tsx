'use client'

import { useQuery } from '@tanstack/react-query'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import { pct as percent } from '@wrapped/lib/cards'
import type { TStoryImages } from '@wrapped/lib/storyData'
import { isRelationshipVaultVisible, vaultIdentity } from '@wrapped/lib/vaultIdentity'
import {
  type TLivePerformance,
  type TVaultIdentity,
  type TWrapped,
  vaultIdentitiesSchema
} from '@yearn/wrapped-contract'

export function VaultMarquee({
  payload,
  performance,
  loading = false,
  isDemo = false,
  preparedIdentities,
  images,
  showHeading = true
}: {
  payload: TWrapped
  performance?: TLivePerformance
  loading?: boolean
  isDemo?: boolean
  preparedIdentities?: TVaultIdentity[]
  images?: TStoryImages
  showHeading?: boolean
}) {
  const identities = useQuery({
    queryKey: ['wrapped-vault-identities', payload.address.toLowerCase()],
    enabled: !isDemo && !preparedIdentities,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/vault-identities?address=${encodeURIComponent(payload.address)}`, {
        signal,
        cache: 'no-store'
      })
      if (!response.ok) throw Error('Vault metadata unavailable')
      return vaultIdentitiesSchema.parse(await response.json()).vaults
    },
    staleTime: 3600000,
    retry: false
  })
  const vaults = payload.vaults.filter(isRelationshipVaultVisible).map((v) => ({
    ...((preparedIdentities ?? identities.data)?.find(
      (x) => x.chainId === v.chainId && x.address.toLowerCase() === v.address.toLowerCase()
    ) ?? vaultIdentity(v, null)),
    hasDailyPosition: v.hasDailyPosition
  }))
  const splitLanes = vaults.length >= 6
  const lanes = (splitLanes ? [0, 1].map((lane) => vaults.filter((_, i) => i % 2 === lane)) : [vaults]).filter(
    (lane) => lane.length
  )
  const mobileColumns = vaults.length > 6
  const hasMobileLane = !showHeading && splitLanes && !mobileColumns
  const marqueeLanes = [
    ...lanes.map((lane, index) => ({
      vaults: lane,
      className: [index ? 'reverse' : '', hasMobileLane ? 'marquee-lane-desktop' : ''].filter(Boolean).join(' '),
      key: `lane-${index}`
    })),
    ...(hasMobileLane ? [{ vaults, className: 'marquee-lane-mobile', key: 'mobile' }] : [])
  ]
  const mobileRows = mobileColumns ? Math.floor(vaults.length / 2) : vaults.length
  return (
    <>
      {showHeading && <h2>Your vaults</h2>}
      <section
        className={`vault-marquee${mobileColumns ? ' vault-marquee-columns' : ''}`}
        aria-label="All vaults held this year"
        tabIndex={showHeading ? undefined : 0}
        style={{ '--marquee-mobile-rows': mobileRows } as React.CSSProperties}
      >
        {marqueeLanes.map((lane) => (
          <div
            className={`marquee-lane ${lane.className}`}
            key={lane.key}
            style={
              {
                '--marquee-duration': `${Math.max(24, lane.vaults.length * 5)}s`,
                '--marquee-mobile-duration': `${lane.vaults.length * (mobileColumns ? 5 : 3)}s`
              } as React.CSSProperties
            }
          >
            <div className="marquee-track">
              {['original', 'repeat'].map((copy) => (
                <ul className="marquee-group" key={copy} aria-hidden={copy === 'repeat' ? true : undefined}>
                  {lane.vaults.map((v) => {
                    const result = performance?.families.find(
                      (f) => f.chainId === v.chainId && f.address.toLowerCase() === v.address.toLowerCase()
                    )
                    const available = result?.returnPct != null
                    const snapshotMissing = !available && v.hasDailyPosition === false
                    return (
                      <li
                        className="marquee-card"
                        key={`${v.chainId}:${v.address}`}
                        data-vault={`${v.chainId}:${v.address}`}
                      >
                        <VaultAssetLogo key={`${v.logo}:${v.assetSymbol}`} vault={v} images={images} />
                        <span className="marquee-name">
                          <strong>{v.name}</strong>
                          <small>{payload.coverage.chains.find((c) => c.id === v.chainId)?.name ?? v.chainId}</small>
                        </span>
                        {result && (
                          <span
                            className="marquee-return"
                            title={
                              snapshotMissing
                                ? 'The holding ended before it appeared in a daily snapshot.'
                                : result?.baselineDate
                                  ? `${result.baselineDate} → ${result.endDate}`
                                  : undefined
                            }
                          >
                            <small>Your held-period return</small>
                            <b className={available && result!.returnPct! < 0 ? 'screen-negative' : ''}>
                              {loading
                                ? 'Loading…'
                                : available
                                  ? percent(result!.returnPct!)
                                  : snapshotMissing
                                    ? 'No daily data'
                                    : 'Return unavailable'}
                            </b>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              ))}
            </div>
          </div>
        ))}
      </section>
      {vaults.length === 0 && <p className="screen-note">No vaults were found for this year.</p>}
    </>
  )
}
