'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { BundlePicker } from '@wrapped/components/BundlePicker'
import { StoryVisualSlide } from '@wrapped/components/StoryVisualSlide'
import { resolveBundleEnsName } from '@wrapped/lib/bundleEns'
import {
  buildCards,
  isActivityCard,
  isBalanceCard,
  isHourlyActivityCard,
  isReturnCard,
  shortAddress
} from '@wrapped/lib/cards'
import { demo, demoLocalActivityHours, demoVaultBalances } from '@wrapped/lib/demo'
import { renderCard } from '@wrapped/lib/export'
import { buildPortfolioBreakdown } from '@wrapped/lib/portfolioBreakdown'
import { advanceScrollGesture, canScrollWithin, initialScrollGesture } from '@wrapped/lib/scrollNavigation'
import { loadBundleStoryData, loadStoryData, type TStoryVaultData } from '@wrapped/lib/storyData'
import { buildVaultBalanceBreakdown } from '@wrapped/lib/vaultBalanceBreakdown'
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

function Entry() {
  const router = useRouter()
  const [input, setInput] = useState('')
  const { address } = useAccount()
  const { disconnect } = useDisconnect()
  const { openWalletDrawer } = useWalletDrawer()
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
    onSuccess: (result) =>
      router.push(
        `/?address=${encodeURIComponent(result.address)}${result.name ? `&name=${encodeURIComponent(result.name)}` : ''}`
      )
  })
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
          <div className="entry-divider">
            <BundlePicker />
          </div>
          <button
            type="button"
            className="primary"
            onClick={() => (address ? resolve.mutate(address) : openWalletDrawer())}
            disabled={resolve.isPending}
          >
            {address ? `Wrap ${shortAddress(address)}` : 'Connect wallet'}
          </button>
          {address && (
            <button type="button" className="text-button" onClick={() => disconnect()}>
              Disconnect wallet
            </button>
          )}
          <p className="entry-status" role="status">
            {resolve.isPending
              ? 'Finding your wallet…'
              : (resolve.error?.message ?? 'This is a read only operation. No signature or transaction required.')}
          </p>
          <p className="entry-status">
            For this recap, wallet data is fetched on demand and temporarily cached by Yearn’s data services. We do not
            collect any data beyond what is publicly available onchain.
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

function Story({
  payload,
  name,
  isDemo,
  vaultData
}: {
  payload: TWrapped
  name?: string
  isDemo: boolean
  vaultData?: TStoryVaultData
}) {
  const localHours = useMemo(() => (isDemo ? demoLocalActivityHours() : payload.activity.localHours), [isDemo, payload])
  const vaultBalance = useMemo(
    () =>
      buildVaultBalanceBreakdown(
        isDemo ? demoVaultBalances : payload.highlights?.vaultBalances,
        payload.vaults,
        vaultData?.identities
      ),
    [isDemo, payload, vaultData]
  )
  const hasVaultBalance = vaultBalance?.balance.some(({ value }) => value !== null)
  const balanceBreakdown = hasVaultBalance ? vaultBalance?.breakdown : null
  const cards = buildCards(
    payload,
    name,
    isDemo,
    localHours,
    hasVaultBalance ? vaultBalance?.balance : vaultData?.performance.balance
  )
  const breakdown = useMemo(() => buildPortfolioBreakdown(payload, vaultData, isDemo), [payload, vaultData, isDemo])
  const [active, setActive] = useState(0)
  const [announcement, setAnnouncement] = useState('')
  const [exporting, setExporting] = useState(false)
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
        target?.closest('input,summary,textarea,select,[contenteditable=true],[role=dialog]') ||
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
  const exportImage = async (action: 'save' | 'copy' | 'share') => {
    if (card.id === 'identity' || exporting) return
    setExporting(true)
    setAnnouncement('Preparing your image…')
    try {
      const exportBreakdown =
        card.id === 'return-breakdown' ? breakdown : card.id === 'balance-breakdown' ? balanceBreakdown : null
      const blob = await renderCard(card, isDemo, exportBreakdown)
      const file = new File([blob], `yearn-wrapped-2026-${card.id}.png`, { type: 'image/png' })
      if (action === 'copy') {
        if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
          throw new Error('Image copying is unavailable. Use Save image instead.')
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        setAnnouncement('Image copied.')
      } else if (action === 'share') {
        if (!navigator.canShare?.({ files: [file] }))
          throw new Error('Image sharing is unavailable. Use Save image instead.')
        await navigator.share({ files: [file], title: 'Yearn Wrapped 2026' })
        setAnnouncement('Image shared.')
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = file.name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
        setAnnouncement('Image saved.')
      }
    } catch (error) {
      setAnnouncement(
        error instanceof Error && error.name === 'AbortError'
          ? 'Sharing cancelled.'
          : error instanceof Error
            ? error.message
            : 'The image could not be exported.'
      )
    } finally {
      setExporting(false)
    }
  }
  return (
    <main className="story" ref={story}>
      {!payload.coverage.isComplete && (
        <details className="coverage">
          <summary>Some data is incomplete</summary>
          {payload.coverage.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
        </details>
      )}
      <div className="story-stage">
        <section
          key={slideKey}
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
            {visual ? (
              <StoryVisualSlide
                card={card}
                payload={payload}
                isDemo={isDemo}
                vaultData={vaultData}
                breakdown={breakdown}
                balanceBreakdown={balanceBreakdown}
              />
            ) : (
              <>
                <TypedGreeting text={card.value} />
                <p className="wallet-address">
                  {payload.addresses
                    ? `${payload.addresses.length} ${payload.addresses.length === 1 ? 'wallet' : 'wallets'}`
                    : payload.address}
                </p>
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
        <div className="export-actions">
          <button
            type="button"
            title="Save image"
            aria-label="Save image"
            disabled={active === 0 || exporting}
            onClick={() => void exportImage('save')}
          >
            ↓
          </button>
          <button
            type="button"
            title="Copy image"
            aria-label="Copy image"
            disabled={active === 0 || exporting}
            onClick={() => void exportImage('copy')}
          >
            ▣
          </button>
          <button
            type="button"
            title="Share image"
            aria-label="Share image"
            disabled={active === 0 || exporting}
            onClick={() => void exportImage('share')}
          >
            ↗
          </button>
        </div>
        <p className="export-status" role="status">
          {announcement}
        </p>
      </footer>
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

function Recap({ target, name }: { target: string | Address[]; name?: string }) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const client = usePublicClient()
  const wallets = typeof target === 'string' ? target.toLowerCase() : target.toSorted()
  const isBundle = Array.isArray(wallets)
  const query = useQuery({
    queryKey: ['wrapped-prepared-story', wallets, 2026, timeZone],
    queryFn: async ({ signal }) => {
      if (!isBundle) return { ...(await loadStoryData(wallets, signal, timeZone)), bundleName: undefined }
      const [story, bundleName] = await Promise.all([
        loadBundleStoryData(wallets, signal, timeZone),
        client ? resolveBundleEnsName(client, wallets) : undefined
      ])
      return { ...story, bundleName }
    },
    retry: false,
    staleTime: 15 * 60_000,
    refetchOnWindowFocus: false
  })
  if (query.isPending)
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
      name={isBundle ? query.data.bundleName : name}
      isDemo={false}
    />
  )
}

export function WrappedApp({ address, name, isDemo }: { address?: string; name?: string; isDemo: boolean }) {
  const hash = useSyncExternalStore(
    subscribeToBundleHash,
    () => window.location.hash,
    () => ''
  )
  const shared = new URLSearchParams(hash.slice(1)).get('bundle')
  const bundle = shared && !isDemo ? parseBundleShare(shared) : null
  return (
    <div className="wrapped-shell">
      <header className="topbar">
        <Link href="/" onClick={bundle ? clearBundleHash : undefined} aria-label="Yearn Wrapped home">
          <Image src="/yearn-wrapped-lockup.svg" alt="Yearn Wrapped" width={194} height={24} priority />
        </Link>
        <div className="header-actions">
          <Link
            className="experiments-link"
            href={address && !bundle ? `/experiments?address=${address}` : '/experiments'}
          >
            Explore ideas
          </Link>
          <a href="https://yearn.fi" target="_blank" rel="noreferrer">
            Yearn ↗
          </a>
        </div>
      </header>
      {isDemo ? (
        <Story payload={demo} isDemo />
      ) : bundle ? (
        <Recap target={bundle.wallets} />
      ) : address ? (
        <Recap key={address} target={address} name={name} />
      ) : (
        <Entry />
      )}
    </div>
  )
}
