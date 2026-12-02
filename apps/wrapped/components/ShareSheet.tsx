'use client'
import { useQuery } from '@tanstack/react-query'
import type { TCard, TDeck } from '@wrapped/lib/cards'
import { renderCard } from '@wrapped/lib/export'
import type { TSignedShares } from '@wrapped/lib/share'
import { displayMode, modes, safeEns, shareCopy, shareParams, type TFormat, type TMode } from '@wrapped/lib/share'
import { wrappedSite } from '@wrapped/lib/site'
import { useThemePreference } from '@yearn/site-header/theme'
import type { TWrapped } from '@yearn/wrapped-contract'
import { useEffect, useRef, useState } from 'react'

const savedFormat = (): TFormat => {
  try {
    return localStorage.getItem('wrapped-format') === 'story' ? 'story' : 'square'
  } catch {
    return 'square'
  }
}
export function ShareSheet({
  card,
  signedShares,
  deck,
  address,
  ens: verifiedName,
  isDemo,
  bundle,
  byVault,
  vaults,
  months,
  onClose,
  onAction
}: {
  signedShares?: TSignedShares
  card: TCard
  deck: TDeck
  address?: string
  ens?: string
  isDemo: boolean
  bundle: boolean
  byVault: boolean
  vaults?: TWrapped['vaults']
  months?: TWrapped['activity']['monthly']
  onClose: () => void
  onAction: (action: string, mode: TMode, format: TFormat) => void
}) {
  const ens = verifiedName && safeEns(verifiedName) ? verifiedName : undefined
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState(() => displayMode(new URLSearchParams(location.search).get('m')))
  const [format, setFormat] = useState<TFormat>(savedFormat),
    [status, setStatus] = useState('')
  const dark = useThemePreference() !== 'light'
  const params = shareParams(card, deck, mode),
    copy = shareCopy(params, bundle ? undefined : ens)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const sample = useQuery({
    queryKey: ['wrapped-demo-share', timeZone],
    enabled: isDemo,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/recap?story=1&demo=1&timeZone=' + encodeURIComponent(timeZone), { signal })
      if (!response.ok) throw new Error('Demo preview unavailable')
      return (await response.json()).signedShares as TSignedShares
    }
  })
  const signed = (isDemo ? sample.data : signedShares)?.[card.id]?.[mode]
  const linkReady = !isDemo || !sample.isPending
  const link = new URL(isDemo ? './' : 'r/' + encodeURIComponent(ens || address || '') + '/' + card.id, wrappedSite())
  link.search = signed ?? new URLSearchParams({ card: card.id, m: mode }).toString()
  if (isDemo) link.searchParams.set('demo', '1')
  else link.searchParams.delete('card')
  if (ens && !bundle) link.searchParams.set('ens', '1')
  const text = [
    copy.title.replace(/[.!?]$/, '') + '.',
    copy.line,
    copy.goTo ? 'My go-to vault: ' + copy.goTo + '.' : '',
    '@yearnfi #YearnWrapped'
  ]
    .filter(Boolean)
    .join(' ')
  const query = useQuery({
    queryKey: ['wrapped-export', address || 'bundle', card.id, format, mode, dark, byVault, params.toString(), ens],
    queryFn: () =>
      renderCard(copy, card, deck, format, dark, byVault, {
        ens: bundle ? undefined : ens,
        demo: isDemo,
        months,
        vaults
      }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity
  })
  const blob = query.data
  const file = blob ? new File([blob], 'yearn-wrapped-2026-' + card.id + '.png', { type: 'image/png' }) : undefined
  const native =
    file && (bundle || linkReady) ? { files: [file], ...(bundle ? {} : { text, url: link.href }) } : undefined
  const canCopy =
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    (typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png'))
  // A native dialog traps focus, handles Escape and restores focus on dismissal.
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  const changeFormat = (v: TFormat) => {
    setFormat(v)
    try {
      localStorage.setItem('wrapped-format', v)
    } catch {}
  }
  const perform = async (action: string, fn: () => unknown) => {
    try {
      await fn()
      onAction(action, mode, format)
      setStatus(
        action === 'link'
          ? 'Link copied.'
          : action === 'copy'
            ? 'Image copied.'
            : action === 'save'
              ? 'Image saved.'
              : 'Shared.'
      )
    } catch (err) {
      setStatus(
        err instanceof Error && err.name === 'AbortError'
          ? 'Share cancelled.'
          : 'Couldn’t finish this action. Please try again.'
      )
    }
  }
  const x = new URL('https://x.com/intent/post')
  x.searchParams.set('text', text)
  x.searchParams.set('url', link.href)
  const fc = new URL('https://warpcast.com/~/compose')
  fc.searchParams.set('text', text)
  fc.searchParams.append('embeds[]', link.href)
  return (
    <dialog ref={dialog} className="share-sheet" aria-labelledby="share-title" onCancel={onClose}>
      <header>
        <h2 id="share-title">{bundle ? 'Share your summary' : 'Share this card'}</h2>
        <button aria-label="Close share sheet" onClick={onClose} type="button">
          ×
        </button>
      </header>
      <fieldset>
        <legend>Show on shared cards</legend>
        <div>
          {Object.entries(modes).map(([key, label]) => (
            <button type="button" key={key} aria-pressed={mode === key} onClick={() => setMode(key as TMode)}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Image format</legend>
        <div>
          {(['square', 'story'] as const).map((v) => (
            <button type="button" key={v} aria-pressed={format === v} onClick={() => changeFormat(v)}>
              {v === 'square' ? 'Square' : 'Story'}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="share-actions">
        {!bundle && linkReady && (
          <>
            <a href={x.href} target="_blank" rel="noreferrer" onClick={() => onAction('x', mode, format)}>
              Post on X ↗
            </a>
            <a href={fc.href} target="_blank" rel="noreferrer" onClick={() => onAction('farcaster', mode, format)}>
              Post on Farcaster ↗
            </a>
            <button type="button" onClick={() => void perform('link', () => navigator.clipboard.writeText(link.href))}>
              Copy link
            </button>
          </>
        )}
        <button
          type="button"
          disabled={!blob}
          onClick={() =>
            void perform('save', () => {
              if (!blob || !file) return
              const url = URL.createObjectURL(blob),
                a = document.createElement('a')
              a.href = url
              a.download = file.name
              a.click()
              setTimeout(() => URL.revokeObjectURL(url), 10000)
            })
          }
        >
          Save image
        </button>
        {canCopy && (
          <button
            type="button"
            disabled={!blob}
            onClick={() =>
              void perform('copy', () => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob! })]))
            }
          >
            Copy image
          </button>
        )}
        {native && navigator.canShare?.(native) && (
          <button type="button" onClick={() => void perform('native', () => navigator.share(native))}>
            Share…
          </button>
        )}
      </div>
      <p role="status">
        {query.isError ? 'Couldn’t prepare the image.' : query.isPending ? 'Preparing image…' : status}
      </p>
    </dialog>
  )
}
