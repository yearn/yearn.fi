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
import { formatApyDisplay } from '@yearn/wrapped-contract/format-apy'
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
  const [layout, setLayout] = useState<'static' | 'single' | 'split'>('static')
  const split = [0, 1].map((lane) => vaults.filter((_, i) => i % 2 === lane))
  const lanes = vaults.length > 1 && layout === 'split' ? split : vaults.length ? [vaults] : []
  const marquee = useRef<HTMLElement>(null)
  const measurement = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const region = marquee.current
    if (!region) return
    const heading = vaults.length === 1 ? region.closest('.slide')?.querySelector('.vaults-heading-text') : null
    const mobile = window.matchMedia('(max-width: 600px)')
    const group = region.querySelector('.marquee-group')
    const probe = measurement.current?.querySelector('.marquee-group')
    const measure = () => {
      if (heading) region.style.setProperty('--single-vault-width', `${heading.getBoundingClientRect().width}px`)
      if (vaults.length <= 1) {
        setLayout('static')
        return
      }
      const vertical = mobile.matches && !showHeading
      const viewport = vertical ? region.clientHeight : region.clientWidth
      if (!viewport) return
      let fullLength: number
      let shortestLane: number
      if (vertical) {
        if (!probe) return
        const gap = parseFloat(getComputedStyle(probe).rowGap) || 0
        // Both mobile layouts use the same card width. Measure once, including wrapped names.
        const heights = Array.from(probe.children, (card) => card.getBoundingClientRect().height)
        const columnLength = (cards: number[]) =>
          cards.reduce((total, height) => total + height, 0) + Math.max(0, cards.length - 1) * gap
        fullLength = columnLength(heights)
        shortestLane = Math.min(...[0, 1].map((lane) => columnLength(heights.filter((_, index) => index % 2 === lane))))
      } else if (group?.firstElementChild) {
        const cardWidth = group.firstElementChild.getBoundingClientRect().width
        const gap = parseFloat(getComputedStyle(group).columnGap) || 0
        const rowWidth = (count: number) => count * cardWidth + Math.max(0, count - 1) * gap
        // Desktop cards have a fixed width at each size, so the shorter row decides whether both can scroll.
        fullLength = rowWidth(vaults.length)
        shortestLane = rowWidth(Math.floor(vaults.length / 2))
      } else {
        return
      }
      const fits = (length: number) => length <= viewport + 1
      setLayout(fits(fullLength) ? 'static' : fits(shortestLane) ? 'single' : 'split')
    }
    const observer = new ResizeObserver(measure)
    observer.observe(region)
    if (heading) observer.observe(heading)
    if (group) observer.observe(group)
    if (probe) {
      observer.observe(probe)
      for (const card of probe.children) observer.observe(card)
    }
    mobile.addEventListener('change', measure)
    measure()
    return () => {
      observer.disconnect()
      mobile.removeEventListener('change', measure)
    }
  }, [vaults.length, showHeading, layout])

  const renderCards = (lane: typeof vaults, measure = false) =>
    lane.map((v) => {
      const result = performance?.families.find(
        (f) => f.chainId === v.chainId && f.address.toLowerCase() === v.address.toLowerCase()
      )
      const annualized = annualizeReturn(result?.returnPct, v.heldDays)
      const available = result?.returnPct != null
      const snapshotMissing = !available && v.hasDailyPosition === false
      return (
        <li className="marquee-card" key={`${v.chainId}:${v.address}`} data-vault={`${v.chainId}:${v.address}`}>
          <span className="marquee-identity">
            {measure ? (
              <span className="marquee-logo" />
            ) : (
              <VaultAssetLogo key={`${v.logo}:${v.assetSymbol}`} vault={v} images={images} />
            )}
            <span className="marquee-name">
              <strong>{v.name}</strong>
              <small>{payload.coverage.chains.find((c) => c.id === v.chainId)?.name ?? v.chainId}</small>
            </span>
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
                {loading ? 'Loading…' : annualized === undefined ? 'Unavailable' : formatApyDisplay(annualized / 100)}
              </b>
            </span>
          </span>
        </li>
      )
    })

  return (
    <>
      {showHeading && <Hero value="All your Vaults this year." label="" heading />}
      <section
        ref={marquee}
        className={`vault-marquee${vaults.length === 1 ? ' vault-marquee-single' : ''}${layout === 'split' ? ' vault-marquee-columns' : ''}`}
        aria-label="All vaults held this year"
        tabIndex={showHeading ? undefined : 0}
      >
        {lanes.map((lane, index) => (
          <div
            className={index ? 'marquee-lane reverse' : 'marquee-lane'}
            data-fits={layout === 'static' ? '' : undefined}
            key={index ? 'reverse' : 'forward'}
            style={
              {
                '--marquee-duration': `${Math.max(24, lane.length * 5)}s`,
                '--marquee-mobile-duration': `${lane.length * (layout === 'split' ? 5 : 3)}s`
              } as React.CSSProperties
            }
          >
            <div className="marquee-track">
              {['original', 'repeat'].map((copy) => (
                <ul className="marquee-group" key={copy} aria-hidden={copy === 'repeat' ? true : undefined}>
                  {renderCards(lane)}
                </ul>
              ))}
            </div>
          </div>
        ))}
      </section>
      {!showHeading && vaults.length > 1 && (
        <div className="marquee-measure" ref={measurement} aria-hidden="true">
          <div className="vault-marquee">
            <div className="marquee-lane">
              <ul className="marquee-group">{renderCards(vaults, true)}</ul>
            </div>
          </div>
        </div>
      )}
      {vaults.length === 0 && <p className="screen-note">No vaults were found for this year.</p>}
    </>
  )
}
