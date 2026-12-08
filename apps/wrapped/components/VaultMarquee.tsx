'use client'

import { useQuery } from '@tanstack/react-query'
import { Hero } from '@wrapped/components/ScreenPrimitives'
import { VaultAssetLogo } from '@wrapped/components/VaultAssetLogo'
import { percent } from '@wrapped/lib/experiments'
import { annualizeReturn } from '@wrapped/lib/highlights'
import type { TStoryImages } from '@wrapped/lib/storyData'
import { isRelationshipVaultVisible, vaultIdentity } from '@wrapped/lib/vaultIdentity'
import {
  type TLivePerformance,
  type TVaultIdentity,
  type TWrapped,
  vaultIdentitiesSchema
} from '@yearn/wrapped-contract'
import { useLayoutEffect, useRef, useState } from 'react'

export function VaultMarquee({
  payload,
  performance,
  loading = false,
  preparedIdentities,
  images,
  showHeading = true
}: {
  payload: TWrapped
  performance?: TLivePerformance
  loading?: boolean
  preparedIdentities?: TVaultIdentity[]
  images?: TStoryImages
  showHeading?: boolean
}) {
  const identities = useQuery({
    queryKey: ['wrapped-vault-identities', payload.address.toLowerCase()],
    enabled: !preparedIdentities,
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
    hasDailyPosition: v.hasDailyPosition,
    heldDays: v.isComplete ? v.heldDays : undefined
  }))
  const [splitLanes, setSplitLanes] = useState(false)
  const lanes = (splitLanes ? [0, 1].map((lane) => vaults.filter((_, i) => i % 2 === lane)) : [vaults]).filter(
    (lane) => lane.length
  )
  const mobileColumns = vaults.length > 6
  const mobileRows = mobileColumns ? Math.floor(vaults.length / 2) : vaults.length
  const marquee = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const region = marquee.current
    if (!region) return
    const heading = vaults.length === 1 ? region.closest('.slide')?.querySelector('.vaults-heading-text') : null
    const mobile = window.matchMedia('(max-width: 600px)')
    const lanes = [...region.querySelectorAll<HTMLElement>('.marquee-lane')]
    const measure = () => {
      if (heading) region.style.setProperty('--single-vault-width', `${heading.getBoundingClientRect().width}px`)
      const vertical = mobile.matches && !showHeading
      const firstLane = lanes[0]
      const firstGroup = firstLane?.querySelector('.marquee-group')
      if (vertical) {
        setSplitLanes(mobileColumns)
      } else if (firstGroup?.childElementCount && firstLane.clientWidth) {
        // Each horizontal card takes one share of its group width, including the gap.
        const cardSpace = firstGroup.getBoundingClientRect().width / firstGroup.childElementCount
        const shortestRow = Math.floor(vaults.length / 2) * cardSpace
        setSplitLanes(vaults.length >= 8 && shortestRow > firstLane.clientWidth + 1)
      }
      lanes.forEach((lane) => {
        const group = lane.querySelector('.marquee-group')
        if (!group || lane.clientWidth === 0) return
        const first = group.firstElementChild?.getBoundingClientRect()
        const last = group.lastElementChild?.getBoundingClientRect()
        if (!first || !last) return
        const fits =
          heading ||
          (vertical
            ? last.bottom - first.top <= region.clientHeight + 1
            : group.getBoundingClientRect().width <= lane.clientWidth + 1)
        lane.toggleAttribute('data-fits', Boolean(fits))
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(region)
    if (heading) observer.observe(heading)
    lanes.forEach((lane) => {
      const group = lane.querySelector('.marquee-group')
      if (group) observer.observe(group)
    })
    mobile.addEventListener('change', measure)
    measure()
    return () => {
      observer.disconnect()
      mobile.removeEventListener('change', measure)
    }
  }, [vaults.length, showHeading, splitLanes, mobileColumns])
  return (
    <>
      {showHeading && <Hero value="All your Vaults this year." label="" heading />}
      <section
        ref={marquee}
        className={`vault-marquee${vaults.length === 1 ? ' vault-marquee-single' : ''}${mobileColumns ? ' vault-marquee-columns' : ''}`}
        aria-label="All vaults held this year"
        tabIndex={showHeading ? undefined : 0}
        style={{ '--marquee-mobile-rows': mobileRows } as React.CSSProperties}
      >
        {lanes.map((lane, index) => (
          <div
            className={index ? 'marquee-lane reverse' : 'marquee-lane'}
            key={index ? 'reverse' : 'forward'}
            style={
              {
                '--marquee-duration': `${Math.max(24, lane.length * 5)}s`,
                '--marquee-mobile-duration': `${lane.length * (mobileColumns ? 5 : 3)}s`
              } as React.CSSProperties
            }
          >
            <div className="marquee-track">
              {['original', 'repeat'].map((copy) => (
                <ul className="marquee-group" key={copy} aria-hidden={copy === 'repeat' ? true : undefined}>
                  {lane.map((v) => {
                    const result = performance?.families.find(
                      (f) => f.chainId === v.chainId && f.address.toLowerCase() === v.address.toLowerCase()
                    )
                    const annualized = annualizeReturn(result?.returnPct, v.heldDays)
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
                          <span className="marquee-return-line">
                            <small>Your held-period return</small>
                            <b className={available && result!.returnPct! < 0 ? 'screen-negative' : ''}>
                              {loading
                                ? 'Loading…'
                                : available
                                  ? percent(result!.returnPct!)
                                  : snapshotMissing
                                    ? 'No daily data'
                                    : 'Unavailable'}
                            </b>
                          </span>
                          <span className="marquee-return-line">
                            <small>Annualized return</small>
                            <b className={annualized !== undefined && annualized < 0 ? 'screen-negative' : undefined}>
                              {loading ? 'Loading…' : annualized === undefined ? 'Unavailable' : percent(annualized)}
                            </b>
                          </span>
                        </span>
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
