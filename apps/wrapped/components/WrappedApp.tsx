'use client'

import { useQueries, useQuery } from '@tanstack/react-query'
import { BundlePicker } from '@wrapped/components/BundlePicker'
import { SharedProfile, SharedProfileLoading, SharedRecapPage } from '@wrapped/components/SharedProfile'
import { StoryVisualSlide } from '@wrapped/components/StoryVisualSlide'
import { SummaryHeading } from '@wrapped/components/SummaryHeading'
import { SummaryStyles } from '@wrapped/components/SummaryStyles'
import { WalletLookup } from '@wrapped/components/WalletLookup'
import { WrappedHeader } from '@wrapped/components/WrappedHeader'
import { WrappedPageview } from '@wrapped/components/WrappedPageview'
import {
  buildCards,
  isActivityCard,
  isBalanceCard,
  isHourlyActivityCard,
  isReturnCard,
  shortAddress
} from '@wrapped/lib/cards'
import { buildPortfolioBreakdown } from '@wrapped/lib/portfolioBreakdown'
import { readSharedRecap } from '@wrapped/lib/recapShare'
import { advanceScrollGesture, canScrollWithin, initialScrollGesture } from '@wrapped/lib/scrollNavigation'
import { loadBundleStoryData, loadStoryData, NoRecapHistory, type TStoryVaultData } from '@wrapped/lib/storyData'
import { buildVaultBalanceBreakdown } from '@wrapped/lib/vaultBalanceBreakdown'
import { formatWalletAddress, useWalletDrawer } from '@yearn/wallet-ui'
import { resolveEnsName } from '@yearn/wallet-ui/ens'
import { parseBundleShare } from '@yearn/wallet-ui/portfolioBundles'
import { type TWrapped, wrappedBundleSizeMessage } from '@yearn/wrapped-contract'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Address } from 'viem'
import { mainnet } from 'viem/chains'
import { useAccount, useDisconnect, usePublicClient } from 'wagmi'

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
          <BundlePicker />
          <button type="button" className="primary" onClick={onConnect}>
            {address ? `Wrap ${shortAddress(address)}` : 'Connect wallet'}
          </button>
          {address && (
            <button type="button" className="text-button" onClick={() => disconnect()}>
              Disconnect wallet
            </button>
          )}
          <p className="entry-status">
            Yearn Wrapped fetches public onchain data on demand. Shared cards are stored indefinitely.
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

function BundleMarquee({ name, wallets }: { name: string; wallets: readonly string[] }) {
  const client = usePublicClient({ chainId: mainnet.id })
  const ensNames = useQueries({
    queries: wallets.map((wallet) => ({
      queryKey: ['wrapped-bundle-ens', wallet.toLowerCase()],
      queryFn: () => (client ? resolveEnsName(client, wallet as Address) : null),
      enabled: Boolean(client),
      staleTime: 10 * 60 * 1000,
      retry: false
    }))
  })
  const members = wallets.map((wallet, index) => ({ wallet, ensName: ensNames[index]?.data }))
  return (
    <div className="wallet-address bundle-marquee">
      <div
        className="marquee-track"
        style={{ '--marquee-duration': `${Math.max(14, wallets.length * 5)}s` } as React.CSSProperties}
      >
        {['original', 'repeat'].map((copy) => (
          <ul className="marquee-group" key={copy} aria-label="Bundle details" aria-hidden={copy === 'repeat'}>
            <li>
              <strong>{name}</strong>
              <span aria-hidden="true">·</span>
            </li>
            {members.map(({ wallet, ensName }) => (
              <li key={wallet} title={wallet} aria-label={ensName ?? wallet}>
                <span aria-hidden="true">{ensName ?? formatWalletAddress(wallet)}</span>
                <span aria-hidden="true">·</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  )
}

function Story({ payload, name, vaultData }: { payload: TWrapped; name?: string; vaultData?: TStoryVaultData }) {
  const vaultBalance = useMemo(
    () => buildVaultBalanceBreakdown(payload.highlights?.vaultBalances, payload.vaults, vaultData?.identities),
    [payload, vaultData]
  )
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
  const [summaryShareOpen, setSummaryShareOpen] = useState(false)
  const exporting = summaryShareOpen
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
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.share-builder, .recap-style-settings')) return
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1)
      if (target?.closest('.persona-picker') || canScrollWithin(target, root, delta)) {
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
        (target?.closest('.persona-picker') && ['ArrowUp', 'ArrowDown'].includes(event.key)) ||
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
  return (
    <main className="story" ref={story}>
      <div className="story-stage">
        <section
          key={slideKey}
          className="slide-area"
          onTouchStart={(event) => {
            const target = event.target instanceof Element ? event.target : null
            if (event.touches.length !== 1 || target?.closest('.recap-share-dialog, .persona-picker')) {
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
            ) : payload.addresses?.length ? (
              <div className="bundle-intro">
                <TypedGreeting text={card.title} />
                <BundleMarquee name={card.value} wallets={payload.addresses} />
              </div>
            ) : (
              <>
                <TypedGreeting text={card.value} />
                {name?.trim() && <p className="wallet-address">{payload.address}</p>}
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
          {!visual && (
            <p className="slide-nav-prompt">{bundle ? 'Scroll down for your recap.' : 'Scroll down to see yours.'}</p>
          )}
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
            aria-label="Share summary"
            aria-haspopup="dialog"
            onClick={() => setSummaryShareOpen(true)}
          >
            <span className="story-share-label">Share summary</span>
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
          onShareClose={() => setSummaryShareOpen(false)}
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
  const goHome = () => (shared !== null ? window.location.assign('/') : router.push('/'))
  const hasRecap = Boolean(bundle || address)
  const viewingCard = sharedCardView || (profileView && hasRecap)
  return (
    <div className="wrapped-shell">
      {hash !== null && <WrappedPageview page={viewingCard ? '/shared' : hasRecap ? '/recap' : '/'} />}
      <WrappedHeader
        viewedWallet={viewedWallet}
        walletTitle={sharedCardView ? undefined : (bundle?.name ?? address)}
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
      ) : shared !== null ? (
        <main className="state">
          <h1>That bundle link couldn’t be opened.</h1>
          <p role="alert">{wrappedBundleSizeMessage}</p>
          <Link href="/" onClick={clearBundleHash}>
            Back to wallet entry
          </Link>
        </main>
      ) : profileView && hash === null ? (
        <SharedProfileLoading />
      ) : (
        <Entry onConnect={connect} />
      )}
    </div>
  )
}
