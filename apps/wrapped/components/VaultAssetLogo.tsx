'use client'

import type { TStoryImages } from '@wrapped/lib/storyData'
import { smallVaultLogo } from '@wrapped/lib/vaultIdentity'
import type { TVaultIdentity } from '@yearn/wrapped-contract'
import { useEffect, useRef, useState } from 'react'

export function VaultAssetLogo({
  vault,
  images,
  showChain = true
}: {
  vault: TVaultIdentity
  images?: TStoryImages
  showChain?: boolean
}) {
  const container = useRef<HTMLSpanElement>(null)
  const smallLogo = smallVaultLogo(vault.logo)
  const largeReady = Boolean(vault.logo && images?.[vault.logo])
  const [nearby, setNearby] = useState(largeReady)
  const [smallStatus, setSmallStatus] = useState<'loading' | 'loaded' | 'failed'>(
    smallLogo && images?.[smallLogo] === true
      ? 'loaded'
      : smallLogo && images?.[smallLogo] === false
        ? 'failed'
        : 'loading'
  )
  const [largeStatus, setLargeStatus] = useState<'loading' | 'loaded' | 'failed'>(largeReady ? 'loaded' : 'loading')
  const largeLoaded = largeStatus === 'loaded'
  // Load high-resolution images near the visible lane or viewport when they have not been preloaded.
  useEffect(() => {
    if (largeReady || (vault.logo && images?.[vault.logo] === false)) return
    const element = container.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearby(true)
          observer.disconnect()
        }
      },
      { root: element.closest('.marquee-lane'), rootMargin: '0px 120px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [largeReady, vault.logo, images])
  const initials = vault.assetSymbol.toLowerCase().startsWith('yv')
    ? 'YV'
    : (vault.assetSymbol || vault.name).charAt(0).toUpperCase()
  return (
    <span className="marquee-logo" ref={container} aria-hidden="true">
      {smallStatus !== 'loaded' && !largeLoaded ? <span>{initials}</span> : null}
      {smallLogo && smallStatus !== 'failed' ? (
        // biome-ignore lint/performance/noImgElement: use Yearn's small asset before upgrading without layout shift.
        <img
          className="marquee-asset"
          data-resolution="small"
          src={smallLogo}
          alt=""
          width={48}
          height={48}
          decoding="async"
          style={{ opacity: smallStatus === 'loaded' && !largeLoaded ? 1 : 0 }}
          onLoad={() => setSmallStatus('loaded')}
          onError={() => setSmallStatus('failed')}
        />
      ) : null}
      {vault.logo &&
      images?.[vault.logo] !== false &&
      largeStatus !== 'failed' &&
      smallLogo !== vault.logo &&
      smallStatus !== 'loading' &&
      nearby ? (
        // biome-ignore lint/performance/noImgElement: retain the small image if the deferred high-resolution asset fails.
        <img
          className="marquee-asset"
          data-resolution="large"
          src={vault.logo}
          alt=""
          width={48}
          height={48}
          loading={largeReady ? 'eager' : 'lazy'}
          fetchPriority="low"
          decoding="async"
          style={{ opacity: largeLoaded ? 1 : 0 }}
          onLoad={() => setLargeStatus('loaded')}
          onError={() => setLargeStatus('failed')}
        />
      ) : null}
      {showChain && images?.[vault.chainLogo] !== false && (
        // biome-ignore lint/performance/noImgElement: network badges are served from Yearn tokenassets.
        <img
          className="marquee-chain"
          src={vault.chainLogo}
          alt=""
          width={18}
          height={18}
          onError={(event) => {
            event.currentTarget.style.visibility = 'hidden'
          }}
        />
      )}
    </span>
  )
}
