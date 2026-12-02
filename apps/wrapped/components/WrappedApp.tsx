'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { BundlePicker } from '@wrapped/components/BundlePicker'
import { EmptyStory } from '@wrapped/components/EmptyStory'
import { ShareSheet } from '@wrapped/components/ShareSheet'
import { StoryVisualSlide } from '@wrapped/components/StoryVisualSlide'
import { WrappedHeader } from '@wrapped/components/WrappedHeader'
import { track } from '@wrapped/lib/analytics'
import { resolveBundleEnsName } from '@wrapped/lib/bundleEns'
import { buildDeck, shortAddress, type TCard } from '@wrapped/lib/cards'
import { demo, demoLocalActivityHours } from '@wrapped/lib/demo'
import { emptyDeck } from '@wrapped/lib/emptyDeck'
import { advanceScrollGesture, canScrollWithin, initialScrollGesture } from '@wrapped/lib/scrollNavigation'
import { loadBundleStoryData, loadStoryData, NoHistory, type TStoryVaultData } from '@wrapped/lib/storyData'
import { useWalletDrawer } from '@yearn/wallet-ui'
import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import { parseBundleShare } from '@yearn/wallet-ui/portfolioBundles'
import type { TWrapped } from '@yearn/wrapped-contract'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Address } from 'viem'
import { useAccount, useDisconnect, usePublicClient } from 'wagmi'

const orbitLogos = [
  '/landing-orbit/usdc.png',
  '/landing-orbit/eth.png',
  '/landing-orbit/usds.png',
  '/landing-orbit/bold.svg',
  '/landing-orbit/crvusd.png',
  '/yvusd-128.png'
]

function AddressForm() {
  const router = useRouter()
  const [input, setInput] = useState('')
  const client = usePublicClient()
  const resolve = useMutation({
    mutationFn: async (value: string) => {
      if (/^0x[a-fA-F0-9]{40}$/.test(value)) return { address: value, name: '' }
      if (!value.includes('.') || !client) throw new Error('Enter a wallet address or ENS name.')
      const resolved = await resolveEnsAddress(client, value).catch(() => {
        throw new Error('ENS is temporarily unavailable. Try a wallet address.')
      })
      if (!resolved.address) throw new Error('No wallet address was found for this ENS name.')
      return { address: resolved.address, name: resolved.name }
    },
    onSuccess: (result) => {
      clearBundleHash()
      router.push('/?address=' + encodeURIComponent(result.address))
    }
  })
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          resolve.mutate(input.trim())
        }}
      >
        <label className="sr-only" htmlFor="address-input">
          Wallet address or ENS name
        </label>
        <input
          id="address-input"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="0x… or yourname.eth"
          value={input}
          onChange={(event) => {
            setInput(event.target.value)
            resolve.reset()
          }}
          disabled={resolve.isPending}
          maxLength={255}
        />
        <button type="submit" aria-label="Replay this wallet's year" disabled={!input.trim() || resolve.isPending}>
          ↗
        </button>
      </form>
      {(resolve.isPending || resolve.error) && (
        <p role="status">{resolve.isPending ? 'Finding your wallet…' : resolve.error?.message}</p>
      )}
    </>
  )
}
function Entry() {
  const router = useRouter()
  const { address } = useAccount()
  const { disconnect } = useDisconnect()
  const { openWalletDrawer } = useWalletDrawer()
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
        <p className="intro">A visual overview of your year using Yearn vaults.</p>
        <div className="entry-panel">
          <AddressForm />
          <div className="entry-divider">
            <BundlePicker />
          </div>
          <button
            type="button"
            className="primary"
            onClick={() => (address ? router.push('/?address=' + address) : openWalletDrawer())}
          >
            {address ? `Wrap ${shortAddress(address)}` : 'Connect wallet'}
          </button>
          {address && (
            <button type="button" className="text-button" onClick={() => disconnect()}>
              Disconnect wallet
            </button>
          )}
          <p className="entry-status" role="status">
            Read only. No signature or transaction required.
          </p>
        </div>
      </section>
      <Link className="demo-link" href="/?demo=1">
        Take a look at a demo <span aria-hidden="true">→</span>
      </Link>
    </main>
  )
}

function TypedGreeting({ text }: { text: string }) {
  const [length, setLength] = useState(0)
  // The browser timer drives the typing animation and is cleaned up when the slide unmounts.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLength(text.length)
      return
    }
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

const subscribeTimeZone = () => () => {}
const currentTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const serverTimeZone = () => 'UTC'

function Story({
  payload,
  name,
  isDemo = false,
  vaultData,
  address,
  initialCard,
  bundle = false,
  emptyShares
}: {
  payload?: TWrapped
  name?: string
  isDemo?: boolean
  vaultData?: TStoryVaultData
  address?: string
  initialCard?: string
  bundle?: boolean
  emptyShares?: TStoryVaultData['signedShares']
}) {
  const timeZone = useSyncExternalStore(subscribeTimeZone, currentTimeZone, serverTimeZone)
  const deck = useMemo(
    () =>
      payload
        ? buildDeck(payload, {
            name,
            isDemo,
            vaultData,
            localHours: isDemo ? demoLocalActivityHours(timeZone) : payload.activity.localHours
          })
        : emptyDeck,
    [payload, name, isDemo, vaultData, timeZone]
  )
  const { cards } = deck
  const [index, setActive] = useState(() =>
    Math.max(
      0,
      cards.findIndex((c) => c.id === initialCard)
    )
  )
  const active = Math.min(cards.length - 1, index)
  const [exporting, setExporting] = useState(false)
  const [byVault, setByVault] = useState(false)
  const seen = useRef({ loaded: false, summary: false, shared: false, card: '' })
  const kind = !payload ? 'empty' : isDemo ? 'demo' : bundle ? 'bundle' : 'wallet'
  const story = useRef<HTMLElement>(null)
  const gesture = useRef(initialScrollGesture)
  const touch = useRef<{ x: number; y: number; id: number; canScrollUp: boolean; canScrollDown: boolean } | null>(null)
  const card = cards[active]!
  // Synchronize the browser's URL and record impressions after the visible card changes.
  useEffect(() => {
    const state = seen.current
    const url = new URL(location.href)
    if (!state.loaded) {
      track('recap_loaded', { kind, referral: url.searchParams.has('card') })
      state.loaded = true
    }
    if (state.card !== card.id) {
      track('card_viewed', { card: card.id, kind })
      state.card = card.id
    }
    if (!state.summary && (card.id === 'summary' || card.id === 'start')) {
      track('summary_reached', { card: card.id, kind })
      state.summary = true
    }
    if (url.searchParams.get('card') !== card.id) {
      const clean = new URLSearchParams()
      ;['address', 'demo', 'm'].forEach((key) => {
        const v = url.searchParams.get(key)
        if (v) clean.set(key, v)
      })
      clean.set('card', card.id)
      url.search = clean.toString()
      window.history.replaceState(window.history.state, '', url)
    }
  }, [card.id, kind])
  const shareCard: TCard = bundle
    ? payload
      ? cards.at(-1)!
      : { id: 'summary', title: 'My Yearn 2026', line: 'No Yearn moves in 2026.' }
    : card
  const visual = card.id !== 'identity'
  const previous = () => setActive((index) => Math.max(0, index - 1))
  const next = () => setActive((index) => Math.min(cards.length - 1, index + 1))
  // A non-passive native wheel listener can consume navigation gestures while
  // leaving nested card/chart scrolling and browser zoom to their native behavior.
  useEffect(() => {
    const root = story.current
    if (!root) return
    const handleWheel = (event: WheelEvent) => {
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
      if (exporting) return
      if (
        target?.closest('#head,input,summary,textarea,select,[contenteditable=true],[role=dialog]') ||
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
  }, [cards.length, exporting])
  return (
    <main className="story" ref={story}>
      <div className="story-stage">
        <section
          key={card.id}
          className="slide-area"
          onTouchStart={(event) => {
            if (event.touches.length !== 1) {
              touch.current = null
              return
            }
            const target = event.target instanceof Element ? event.target : null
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
            if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              const target = event.target instanceof Element ? event.target : null
              const legend = target?.closest('.timeline-vault-legend ul')
              if (mobile ? legend && legend.scrollWidth > legend.clientWidth : target?.closest('.vault-marquee')) return
              if (dx < 0) next()
              else previous()
            } else if (!mobile && Math.abs(dy) > 70 && Math.abs(dy) > Math.abs(dx) * 1.5) {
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
            {!payload ? (
              <EmptyStory card={card} clear={clearBundleHash} onAddress={<AddressForm />} />
            ) : visual ? (
              <StoryVisualSlide
                card={card}
                payload={payload}
                deck={deck}
                isDemo={isDemo}
                vaultData={vaultData}
                byVault={byVault}
                onToggle={() => setByVault((v) => !v)}
              />
            ) : (
              <>
                <TypedGreeting key={card.title} text={card.title} />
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
        <div className="pagination">
          <button type="button" aria-label="Previous card" onClick={previous} disabled={active === 0 || exporting}>
            <span className="pagination-arrow-vertical" aria-hidden="true">
              ↑
            </span>
            <span className="pagination-arrow-horizontal" aria-hidden="true">
              ←
            </span>
          </button>
          <span aria-live="polite">
            {isDemo ? 'Demo · ' : ''}
            {String(active + 1).padStart(2, '0')} / {cards.length}
          </span>
          <button
            type="button"
            aria-label="Next card"
            onClick={next}
            disabled={active === cards.length - 1 || exporting}
          >
            <span className="pagination-arrow-vertical" aria-hidden="true">
              ↓
            </span>
            <span className="pagination-arrow-horizontal" aria-hidden="true">
              →
            </span>
          </button>
        </div>
        <button
          type="button"
          className="share-trigger"
          onClick={() => {
            track('share_opened', { card: shareCard.id, kind })
            setExporting(true)
          }}
        >
          {bundle ? 'Share summary' : 'Share'}
        </button>
      </footer>
      {exporting && (
        <ShareSheet
          card={shareCard}
          signedShares={vaultData?.signedShares ?? emptyShares}
          deck={deck}
          address={address}
          ens={name}
          isDemo={isDemo}
          bundle={bundle}
          byVault={byVault}
          vaults={payload?.vaults}
          months={payload?.activity.monthly}
          onClose={() => setExporting(false)}
          onAction={(action, mode, format) => {
            track('share_action', { card: shareCard.id, action, mode, format, kind, first: !seen.current.shared })
            seen.current.shared = true
          }}
        />
      )}
    </main>
  )
}

function clearBundleHash() {
  if (window.location.hash) window.location.hash = ''
}

function subscribeToBundleHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function Loading() {
  const [step, setStep] = useState(0)
  // The holdings API sends one settled response, so rotate status copy on timers.
  useEffect(() => {
    const a = setTimeout(() => setStep(1), 4000),
      b = setTimeout(() => setStep(2), 14000)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [])
  return (
    <main className="state">
      <div className="loader-symbol" aria-hidden="true" />
      <h1 role="status">{['Finding your vaults', 'Pricing your yield', 'Writing your story'][step]}</h1>
      <Link href="/" onClick={clearBundleHash}>
        Back to wallet entry
      </Link>
    </main>
  )
}
function Recap({ target, initialCard }: { target: string | Address[]; initialCard?: string }) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const client = usePublicClient()
  const wallets = typeof target === 'string' ? target.toLowerCase() : target.toSorted()
  const isBundle = Array.isArray(wallets)
  const names = useQuery({
    queryKey: ['wrapped-reverse-name', wallets],
    enabled: !!client,
    queryFn: async () => (await resolveBundleEnsName(client!, isBundle ? wallets : [wallets as Address])) ?? null,
    staleTime: 900000,
    retry: false
  })
  const query = useQuery({
    queryKey: ['wrapped-prepared-story', wallets, 2026, timeZone],
    queryFn: ({ signal }) =>
      isBundle ? loadBundleStoryData(wallets, signal, timeZone) : loadStoryData(wallets, signal, timeZone),
    retry: false,
    staleTime: 900000,
    refetchOnWindowFocus: false
  })
  if (query.isPending) return <Loading />
  const common = {
    address: isBundle ? undefined : (wallets as string),
    bundle: isBundle,
    initialCard,
    name: names.data ?? undefined
  }
  if (
    query.error instanceof NoHistory ||
    (query.data && !query.data.payload.vaults.length && !query.data.payload.activity.monthly.some((m) => m.count > 0))
  )
    return <Story {...common} emptyShares={query.error instanceof NoHistory ? query.error.signedShares : undefined} />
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
  return (
    <Story
      key={`${query.data.payload.address}:${query.data.payload.generatedAt}`}
      payload={query.data.payload}
      vaultData={query.data.vaultData}
      {...common}
    />
  )
}

export function WrappedApp({
  address,
  initialCard,
  isDemo
}: {
  address?: string
  initialCard?: string
  isDemo: boolean
}) {
  const hash = useSyncExternalStore(
    subscribeToBundleHash,
    () => window.location.hash,
    () => ''
  )
  const shared = new URLSearchParams(hash.slice(1)).get('bundle')
  const bundle = shared && !isDemo ? parseBundleShare(shared) : null
  return (
    <div className="wrapped-shell">
      <WrappedHeader onHome={bundle ? clearBundleHash : undefined} />
      {isDemo ? (
        <Story payload={demo} isDemo initialCard={initialCard} />
      ) : bundle ? (
        <Recap key={bundle.wallets.join()} target={bundle.wallets} initialCard={initialCard} />
      ) : address ? (
        <Recap key={address} target={address} initialCard={initialCard} />
      ) : (
        <Entry />
      )}
    </div>
  )
}
