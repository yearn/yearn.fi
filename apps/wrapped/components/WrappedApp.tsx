'use client'

import { useQuery } from '@tanstack/react-query'
import { BundlePicker } from '@wrapped/components/BundlePicker'
import { SharedProfile, SharedProfileLoading, SharedRecapPage } from '@wrapped/components/SharedProfile'
import { ShareSheet } from '@wrapped/components/ShareSheet'
import { StoryVisualSlide } from '@wrapped/components/StoryVisualSlide'
import { SummaryHeading } from '@wrapped/components/SummaryHeading'
import { SummaryStyles } from '@wrapped/components/SummaryStyles'
import { WalletLookup } from '@wrapped/components/WalletLookup'
import { WrappedHeader } from '@wrapped/components/WrappedHeader'
import {
  buildCards,
  isActivityCard,
  isBalanceCard,
  isHourlyActivityCard,
  isReturnCard,
  shortAddress
} from '@wrapped/lib/cards'
import { storyCoverage } from '@wrapped/lib/coverage'
import { renderCard } from '@wrapped/lib/export'
import { buildPortfolioBreakdown } from '@wrapped/lib/portfolioBreakdown'
import { advanceScrollGesture, canScrollWithin, initialScrollGesture } from '@wrapped/lib/scrollNavigation'
import { readSharedRecap } from '@wrapped/lib/recapShare'
import { recapHref } from '@wrapped/lib/shareLayout'
import { loadBundleStoryData, loadStoryData, NoRecapHistory, type TStoryVaultData } from '@wrapped/lib/storyData'
import { buildVaultBalanceBreakdown } from '@wrapped/lib/vaultBalanceBreakdown'
import { IconLinkOut } from '@yearn/site-header/icons/IconLinkOut'
import { formatWalletAddress, useWalletDrawer } from '@yearn/wallet-ui'
import { parseBundleShare } from '@yearn/wallet-ui/portfolioBundles'
import type { TWrapped } from '@yearn/wrapped-contract'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Address } from 'viem'
import { useAccount, useDisconnect } from 'wagmi'

const orbitLogos = [
  '/landing-orbit/usdc.png',
  '/landing-orbit/eth.png',
  '/landing-orbit/usds.png',
  '/landing-orbit/bold.svg',
  '/landing-orbit/crvusd.png',
  '/yvusd-128.png'
]

function Entry({ onConnect }: { onConnect: () => void }) {
  const { address } = useAccount()
  const { disconnect } = useDisconnect()
  return (
    <main className="landing">
      <section className="entry-copy">
        <div className="entry-orbit">
          <h1>
            <Image
              className="entry-planet-type"
              src="/yearn-wrapped-planet.svg"
              alt="yearn wrapped"
              width={340}
              height={340}
              loading="eager"
            />
            <Image
              className="entry-planet-mark"
              src="/landing-orbit/yearn-symbol.svg"
              alt=""
              width={72}
              height={84}
              loading="eager"
            />
          </h1>
          {orbitLogos.map((src, index) => (
            <span
              key={src}
              className="entry-orbit-token"
              style={{ '--orbit-slot': index / orbitLogos.length } as React.CSSProperties}
              aria-hidden="true"
            >
              <Image src={src} alt="" width={72} height={72} sizes="(max-width: 600px) 46px, 72px" loading="eager" />
            </span>
          ))}
        </div>
        <p className="intro">A visual overview of your year using Yearn Vaults.</p>
        <div className="entry-panel">
          <WalletLookup placeholder="enter a wallet or ENS name here." />
          <div className="entry-divider">
            <BundlePicker />
          </div>
          <button type="button" className="primary" onClick={onConnect}>
            {address ? `Wrap ${shortAddress(address)}` : 'Connect wallet'}
          </button>
          {address && (
            <button type="button" className="text-button" onClick={() => disconnect()}>
              Disconnect wallet
            </button>
          )}
          <p className="entry-status">
            Yearn Wrapped fetches wallet data on demand and temporarily caches it. We do not collect or store any data
            beyond what is publicly available onchain.
          </p>
        </div>
      </section>
    </main>
  )
}

function TypedGreeting({ text }: { text: string }) {
  const [length, setLength] = useState(0)
  // The browser timer drives the typing animation and is cleaned up when the slide unmounts.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLength((current) => {
        if (current + 1 >= text.length) window.clearInterval(timer)
        return Math.min(current + 1, text.length)
      })
    }, 65)
    return () => window.clearInterval(timer)
  }, [text])
  return (
    <h1 className={`greeting ${text.length > 24 ? 'long-value' : ''}`} aria-label={text}>
      <span className="greeting-space" aria-hidden="true">
        {text}
      </span>
      <span aria-hidden="true">{text.slice(0, length)}</span>
    </h1>
  )
}

function Story({ payload, name, vaultData }: { payload: TWrapped; name?: string; vaultData?: TStoryVaultData }) {
  const vaultBalance = useMemo(
    () => buildVaultBalanceBreakdown(payload.highlights?.vaultBalances, payload.vaults, vaultData?.identities),
    [payload, vaultData]
  )
  const coverage = useMemo(() => storyCoverage(payload, vaultData), [payload, vaultData])
  const hasVaultBalance = vaultBalance?.balance.some(({ value }) => value !== null)
  const balanceBreakdown = hasVaultBalance ? vaultBalance?.breakdown : null
  const storyCards = buildCards(
    payload,
    name,
    payload.activity.localHours,
    hasVaultBalance ? vaultBalance?.balance : vaultData?.performance.balance,
    vaultData?.identities,
    vaultData?.snapshotStory,
    vaultData?.bundleFacts
  )
  const summaryCard = storyCards.at(-1)!
  const cards = [...storyCards.slice(0, -1), { ...summaryCard, id: 'custom-summary', title: 'Your year with Yearn' }]
  const breakdown = useMemo(() => buildPortfolioBreakdown(payload, vaultData), [payload, vaultData])
  const searchParams = useSearchParams()
  const cardParam = searchParams.get('card')
  const requestedCard =
    cardParam === 'summary' || cardParam === 'summary-overview'
      ? 'custom-summary'
      : cardParam === 'rhythm'
        ? 'rhythm-breakdown'
        : cardParam
  const requestedHourly = requestedCard !== null && isHourlyActivityCard(requestedCard)
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      cards.findIndex(({ id }) => (requestedHourly ? isHourlyActivityCard(id) : id === requestedCard))
    )
  )
  const [shareFile, setShareFile] = useState<Promise<File> | null>(null)
  const [summaryShareOpen, setSummaryShareOpen] = useState(false)
  const exporting = shareFile !== null || summaryShareOpen
  const story = useRef<HTMLElement>(null)
  const gesture = useRef(initialScrollGesture)
  const touch = useRef<{ x: number; y: number; id: number; canScrollUp: boolean; canScrollDown: boolean } | null>(null)
  const card = cards[active]!
  const slideKey = isReturnCard(card.id)
    ? 'return'
    : isBalanceCard(card.id)
      ? 'balance'
      : isActivityCard(card.id)
        ? 'rhythm'
        : isHourlyActivityCard(card.id)
          ? 'hours'
          : card.id
  const visual = card.id !== 'identity'
  const previous = () => setActive((index) => Math.max(0, index - 1))
  const next = () => setActive((index) => Math.min(cards.length - 1, index + 1))
  // A non-passive native wheel listener can consume navigation gestures while
  // leaving nested card/chart scrolling and browser zoom to their native behavior.
  useEffect(() => {
    const root = story.current
    if (!root) return
    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('.coverage, .share-builder, .recap-style-settings'))
        return
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1)
      if (canScrollWithin(event.target instanceof Element ? event.target : null, root, delta)) {
        gesture.current = initialScrollGesture
        return
      }
      event.preventDefault()
      if (exporting) return
      const result = advanceScrollGesture(gesture.current, delta, performance.now())
      gesture.current = result.gesture
      if (result.step) setActive((index) => Math.max(0, Math.min(cards.length - 1, index + result.step)))
    }
    root.addEventListener('wheel', handleWheel, { passive: false })
    return () => root.removeEventListener('wheel', handleWheel)
  }, [cards.length, exporting])
  // Keyboard navigation is a document event subscription, independent of data fetching.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (
        target?.closest(
          '#head,input,summary,textarea,select,[contenteditable=true],dialog,[role=dialog],.recap-prompt-select'
        ) ||
        (target?.closest('.performance-timeline') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) ||
        (target?.closest('.vault-marquee') &&
          ['ArrowUp', 'ArrowDown'].includes(event.key) &&
          window.matchMedia('(max-width: 600px)').matches)
      )
        return
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault()
        setActive((index) => Math.min(cards.length - 1, index + 1))
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault()
        setActive((index) => Math.max(0, index - 1))
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [cards.length])
  const bundle = Boolean(payload.addresses?.length)
  const shareCard = bundle || card.id === 'identity' || card.id === 'custom-summary' ? summaryCard : card
  const shareLabel = bundle ? 'Share summary' : 'Share'
  const openShare = () => {
    if (shareCard.id === 'summary') {
      setSummaryShareOpen(true)
      return
    }
    const layers =
      shareCard.id === 'return-breakdown'
        ? breakdown
        : shareCard.id === 'balance-breakdown'
          ? balanceBreakdown
          : shareCard.chainBreakdown
    setShareFile(
      renderCard(shareCard, layers).then(
        (blob) => new File([blob], `yearn-wrapped-2026-${shareCard.id}.png`, { type: 'image/png' })
      )
    )
  }
  return (
    <main className="story" ref={story}>
      {(coverage.rows.length > 0 || coverage.notes.length > 0) && (
        <>
          <button
            className="coverage-toggle"
            type="button"
            popoverTarget="story-coverage"
            aria-label="Missing vault data"
            title="Missing vault data"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M10.4 4.2a1.85 1.85 0 0 1 3.2 0l8.1 14a1.85 1.85 0 0 1-1.6 2.8H3.9a1.85 1.85 0 0 1-1.6-2.8z"
                fill="#ffcb52"
                stroke="#805300"
                strokeWidth="1.4"
              />
              <path d="M12 8v5" stroke="#493200" strokeWidth="2" strokeLinecap="round" />
              <circle cx="12" cy="16.5" r="1.2" fill="#493200" />
            </svg>
          </button>
          <section
            id="story-coverage"
            popover="auto"
            role="dialog"
            aria-labelledby="story-coverage-title"
            className="coverage"
          >
            <header>
              <h2 id="story-coverage-title">Missing vault data</h2>
              <button
                type="button"
                popoverTarget="story-coverage"
                popoverTargetAction="hide"
                aria-label="Close missing vault data"
              >
                ×
              </button>
            </header>
            {coverage.notes.map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
            {coverage.rows.length > 0 && (
              <>
                <p>Each total includes the vaults we could measure on that date.</p>
                <ul className="coverage-vaults">
                  {coverage.rows.map(({ key, name, chain, href, effects }) => (
                    <li key={key}>
                      <details>
                        <summary>
                          <strong>{name}</strong> · {chain}{' '}
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`View ${name} on ${chain} at yearn.fi`}
                          >
                            <IconLinkOut width={15} height={15} aria-hidden="true" />
                          </a>
                        </summary>
                        <ul>
                          {effects.map((effect) => (
                            <li key={effect}>{effect}</li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
      <div className="story-stage">
        <section
          key={slideKey}
          className="slide-area"
          onTouchStart={(event) => {
            const target = event.target instanceof Element ? event.target : null
            if (event.touches.length !== 1 || target?.closest('.recap-share-dialog')) {
              touch.current = null
              return
            }
            const finger = event.touches[0]!
            touch.current = {
              x: finger.clientX,
              y: finger.clientY,
              id: finger.identifier,
              canScrollUp: story.current ? canScrollWithin(target, story.current, -1) : false,
              canScrollDown: story.current ? canScrollWithin(target, story.current, 1) : false
            }
          }}
          onTouchCancel={() => {
            touch.current = null
          }}
          onTouchEnd={(event) => {
            const start = touch.current
            touch.current = null
            const finger = event.changedTouches[0]
            if (exporting || !start || !finger || finger.identifier !== start.id) return
            const mobile = window.matchMedia('(max-width: 600px)').matches
            const dx = finger.clientX - start.x
            const dy = finger.clientY - start.y
            if (!mobile && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              const target = event.target instanceof Element ? event.target : null
              if (target?.closest('.vault-marquee')) return
              if (dx < 0) next()
              else previous()
            } else if (Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.5) {
              if (dy < 0 && !start.canScrollDown) next()
              else if (dy > 0 && !start.canScrollUp) previous()
            }
          }}
        >
          <article
            className={`slide${visual ? ' slide-visual' : ''}`}
            data-card={card.id}
            aria-label={`Card ${active + 1} of ${cards.length}`}
          >
            {card.id === 'custom-summary' ? (
              <>
                <SummaryHeading />
                <SummaryStyles
                  cards={storyCards}
                  payload={payload}
                  summary={summaryCard}
                  identities={vaultData?.identities}
                  traits={storyCards.find(({ id }) => id === 'persona')?.personaTraits}
                  ensName={!bundle && name?.toLowerCase().endsWith('.eth') ? name : undefined}
                  bundleName={bundle ? name : undefined}
                  inStory
                />
              </>
            ) : visual ? (
              <StoryVisualSlide
                card={card}
                payload={payload}
                name={name}
                vaultData={vaultData}
                breakdown={breakdown}
                balanceBreakdown={balanceBreakdown}
              />
            ) : (
              <>
                <TypedGreeting text={card.value} />
                {(payload.addresses || name?.trim()) && (
                  <p className="wallet-address">
                    {payload.addresses
                      ? `${payload.addresses.length} ${payload.addresses.length === 1 ? 'wallet' : 'wallets'}`
                      : payload.address}
                  </p>
                )}
                <p className="slide-line">{card.line}</p>
              </>
            )}
          </article>
        </section>
        <nav className="dots" aria-label="Choose a card">
          {cards.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Card ${index + 1}: ${item.title}`}
              aria-current={index === active ? 'step' : undefined}
              disabled={exporting}
              onClick={() => setActive(index)}
            >
              <span />
            </button>
          ))}
        </nav>
      </div>
      <footer className="story-controls">
        <nav className="slide-nav" aria-label="Slide navigation">
          {!visual && <p className="slide-nav-prompt">Scroll down to see yours.</p>}
          {[
            { label: 'Previous slide', icon: 'previous', index: active - 1 },
            { label: 'Next slide', icon: 'next', index: active + 1 }
          ]
            .filter(({ index }) => index < cards.length)
            .map(({ label, icon, index }) => (
              <button
                type="button"
                key={icon}
                className={`slide-nav-${icon}`}
                aria-label={label}
                title={label}
                disabled={exporting || index < 0}
                onClick={() => setActive(index)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 20V7m-6 6 6-6 6 6" transform={icon === 'next' ? 'rotate(180 12 12)' : undefined} />
                </svg>
              </button>
            ))}
        </nav>
        {card.id !== 'custom-summary' && (
          <button
            className="share-trigger"
            type="button"
            aria-label={shareLabel}
            aria-haspopup="dialog"
            onClick={openShare}
          >
            <span className="story-share-label">{shareLabel}</span>
            <svg
              className="story-share-icon"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 15V3m-4 4 4-4 4 4M7 10H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
            </svg>
          </button>
        )}
      </footer>
      {summaryShareOpen && (
        <SummaryStyles
          cards={storyCards}
          payload={payload}
          summary={summaryCard}
          identities={vaultData?.identities}
          traits={storyCards.find(({ id }) => id === 'persona')?.personaTraits}
          ensName={!bundle && name?.toLowerCase().endsWith('.eth') ? name : undefined}
          bundleName={bundle ? name : undefined}
          onShareClose={() => setSummaryShareOpen(false)}
        />
      )}
      {shareFile && (
        <ShareSheet
          filePromise={shareFile}
          cardId={shareCard.id}
          profileHref={recapHref(payload, { profile: true })}
          bundle={bundle}
          onClose={() => setShareFile(null)}
        />
      )}
    </main>
  )
}

function clearBundleHash() {
  window.location.hash = ''
}

function subscribeToBundleHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function Recap({
  target,
  name,
  storedRecaps,
  profileView
}: {
  target: string | Address[]
  name?: string
  storedRecaps: boolean
  profileView: boolean
}) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const wallets = typeof target === 'string' ? target.toLowerCase() : target.toSorted()
  const isBundle = Array.isArray(wallets)
  const query = useQuery({
    queryKey: ['wrapped-prepared-story', wallets, 2026, timeZone, storedRecaps],
    queryFn: ({ signal }) =>
      isBundle
        ? loadBundleStoryData(wallets, signal, timeZone)
        : loadStoryData(wallets, signal, timeZone, storedRecaps),
    retry: false,
    staleTime: 15 * 60_000,
    refetchOnWindowFocus: false
  })
  if (query.isPending) {
    if (profileView) return <SharedProfileLoading />
    return (
      <main className="state">
        <div className="loader-symbol" aria-hidden="true" />
        <h1>
          Finding your{' '}
          <span className="loader-title-tail">
            story
            <span className="loader-dots" aria-hidden="true">
              ...
            </span>
          </span>
        </h1>
        <p role="status">Preparing your history.</p>
        <p className="muted">A first recap can take a few moments.</p>
        <Link href="/" onClick={isBundle ? clearBundleHash : undefined}>
          {isBundle ? 'Back to wallet entry' : 'Back to address entry'}
        </Link>
      </main>
    )
  }
  if (query.error instanceof NoRecapHistory)
    return (
      <main className="state empty-recap">
        <h1>Oops! We didn't find that address.</h1>
        {/* biome-ignore lint/performance/noImgElement: serve the packaged WebP illustration directly. */}
        <img className="empty-recap-art" src="/address-search.webp" alt="" />
        <div className="empty-recap-search">
          <label htmlFor="empty-wallet-address">Search for a different address</label>
          <WalletLookup inputId="empty-wallet-address" />
        </div>
        <p className="empty-recap-vaults">
          It’s not too late to start earning with{' '}
          {/* biome-ignore lint/performance/noImgElement: serve the static SVG wordmark directly. */}
          <img src="/yearn-text.svg" alt="Yearn" />.
          <br />
          <a href="https://yearn.fi/vaults">Explore vaults</a>
        </p>
      </main>
    )
  if (query.isError)
    return (
      <main className="state">
        <p className="eyebrow">YOUR STORY ISN’T LOST</p>
        <h1>Let’s try again.</h1>
        <p role="alert">{query.error.message}</p>
        <button type="button" className="primary" onClick={() => void query.refetch()}>
          Retry recap
        </button>
        <Link href="/" onClick={isBundle ? clearBundleHash : undefined}>
          {isBundle ? 'Try another wallet or bundle' : 'Try another wallet'}
        </Link>
      </main>
    )
  const { payload, vaultData } = query.data
  if (profileView) return <SharedProfile payload={payload} vaultData={vaultData} name={name} />
  return <Story key={`${payload.address}:${payload.generatedAt}`} payload={payload} vaultData={vaultData} name={name} />
}

export function WrappedApp({
  address,
  name,
  profileView,
  sharedCardView,
  storedRecaps
}: {
  address?: string
  name?: string
  profileView: boolean
  sharedCardView: boolean
  storedRecaps: boolean
}) {
  const hash = useSyncExternalStore(
    subscribeToBundleHash,
    () => window.location.hash,
    () => null
  )
  const shared = sharedCardView ? null : new URLSearchParams(hash?.slice(1)).get('bundle')
  const bundle = shared ? parseBundleShare(shared) : null
  const { address: connected } = useAccount()
  const { openWalletDrawer } = useWalletDrawer()
  const router = useRouter()
  const connect = () => (connected ? router.push(`/?address=${connected}`) : openWalletDrawer())
  const viewedWallet = sharedCardView
    ? undefined
    : (bundle?.name ?? (address ? name?.trim() || formatWalletAddress(address) : undefined))
  const goHome = () => (bundle ? window.location.assign('/') : router.push('/'))
  return (
    <div className="wrapped-shell">
      <WrappedHeader
        viewedWallet={viewedWallet}
        walletTitle={sharedCardView ? undefined : (bundle?.name ?? address)}
        onConnect={connect}
        onHome={goHome}
      />
      {sharedCardView ? (
        hash === null ? (
          <SharedProfileLoading />
        ) : (
          <SharedRecapPage card={readSharedRecap(hash)} />
        )
      ) : bundle ? (
        <Recap storedRecaps={storedRecaps} target={bundle.wallets} name={bundle.name} profileView={profileView} />
      ) : address ? (
        <Recap key={address} target={address} name={name} storedRecaps={storedRecaps} profileView={profileView} />
      ) : profileView && hash === null ? (
        <SharedProfileLoading />
      ) : (
        <Entry onConnect={connect} />
      )}
    </div>
  )
}
