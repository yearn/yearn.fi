'use client'

import { defaultRecapHero, RecapPoster } from '@wrapped/components/RecapPoster'
import { ShareActionIcon } from '@wrapped/components/ShareActionIcon'
import { shortAddress, type TCard } from '@wrapped/lib/cards'
import type { TWalletPersona } from '@wrapped/lib/persona'
import { renderRecapPosterImage } from '@wrapped/lib/recapPosterImage'
import {
  normalizedShareEnsName,
  returnHeroIds,
  sharedBundleWalletLabel,
  shareIdPattern,
  type TRecapShareSelection
} from '@wrapped/lib/recapShare'
import { xShareUrl } from '@wrapped/lib/shareLayout'
import { shareStats } from '@wrapped/lib/shareStats'
import type { TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'
import { useEffect, useId, useRef, useState } from 'react'

type TStyle = 'personality' | 'return'
const earnings = 'vault-earnings'
const statSlotIds = ['stat-1', 'stat-2', 'stat-3'] as const
const defaultSelections: Record<string, readonly string[]> = {
  personality: [defaultRecapHero, earnings, 'vaults-held'],
  [defaultRecapHero]: [earnings, 'vaults-held'],
  [earnings]: [defaultRecapHero, 'vaults-held']
}

type TPromptOption = { id: string; label: string; disabled?: boolean }

function PromptSelect({
  prompt,
  value,
  onChange,
  options
}: {
  prompt: string
  value: string
  onChange: (value: string) => void
  options: readonly TPromptOption[]
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  const close = () => {
    menu.current?.hidePopover()
    trigger.current?.focus({ preventScroll: true })
  }

  const focusOption = (list: HTMLDivElement, option?: HTMLButtonElement | null) => {
    if (!option) return
    option.focus({ preventScroll: true })
    const bounds = list.getBoundingClientRect()
    const choice = option.getBoundingClientRect()
    if (choice.top < bounds.top) list.scrollTop -= bounds.top - choice.top
    else if (choice.bottom > bounds.bottom) list.scrollTop += choice.bottom - bounds.bottom
  }

  return (
    <div className="recap-prompt-select">
      <button
        ref={trigger}
        className="recap-prompt-button"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            menu.current?.showPopover()
          }
        }}
      >
        {prompt}
      </button>
      <div
        ref={menu}
        id={id}
        className="recap-prompt-menu"
        role="listbox"
        aria-label={prompt}
        popover="auto"
        onToggle={(event) => {
          const list = event.currentTarget
          const isOpen = list.matches(':popover-open')
          setOpen(isOpen)
          const bounds = trigger.current?.getBoundingClientRect()
          if (!isOpen || !bounds) return
          const gap = 4
          const below = window.innerHeight - bounds.bottom - gap * 2
          const above = bounds.top - gap * 2
          list.style.left = `${bounds.left}px`
          list.style.width = `${bounds.width}px`
          const opensAbove = below < Math.min(list.scrollHeight, 240) && above > below
          list.style.maxHeight = `${Math.min(240, opensAbove ? above : below)}px`
          list.style.top = `${opensAbove ? bounds.top - list.offsetHeight - gap : bounds.bottom + gap}px`
          const initial =
            list.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)') ??
            list.querySelector<HTMLButtonElement>('button:not(:disabled)')
          focusOption(list, initial)
        }}
        onBlur={(event) => {
          const next = event.relatedTarget
          if (next instanceof Node && !event.currentTarget.contains(next) && next !== trigger.current) {
            event.currentTarget.hidePopover()
          }
        }}
        onKeyDown={(event) => {
          const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const current = choices.findIndex((choice) => choice === document.activeElement)
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
            return
          }
          const next =
            event.key === 'Home'
              ? choices[0]
              : event.key === 'End'
                ? choices.at(-1)
                : event.key === 'ArrowDown'
                  ? choices[current + 1]
                  : event.key === 'ArrowUp'
                    ? choices[current - 1]
                    : undefined
          if (['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault()
            focusOption(event.currentTarget, next)
          }
        }}
      >
        {options.map(({ id: optionId, label, disabled }) => (
          <button
            key={optionId}
            type="button"
            role="option"
            aria-selected={value === optionId}
            disabled={disabled}
            tabIndex={-1}
            onClick={() => {
              onChange(optionId)
              close()
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SummaryStyles({
  cards,
  payload,
  summary,
  identities,
  traits,
  ensName,
  inStory = false,
  onShareClose
}: {
  cards: readonly TCard[]
  payload: TWrapped
  summary: TCard
  identities?: readonly TVaultIdentity[]
  traits?: readonly TWalletPersona[]
  ensName?: string
  inStory?: boolean
  onShareClose?: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const modalPreview = useRef<HTMLDivElement>(null)
  const nativeShareImage = useRef<{ selection: string; file: File } | null>(null)
  const savedLink = useRef<{ selection: string; url: URL } | null>(null)
  const dialogTitleId = useId()
  const [mobileShareOpen, setMobileShareOpen] = useState(false)
  const sharing = Boolean(onShareClose) || mobileShareOpen
  useEffect(() => {
    const element = dialog.current
    if (!sharing || !element) return
    element.showModal()
    return () => element.close()
  }, [sharing])
  const [editing, setEditing] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [manualLink, setManualLink] = useState('')
  const [creatingLink, setCreatingLink] = useState(false)
  const [style, setStyle] = useState<TStyle>('personality')
  const [numericHeroId, setNumericHeroId] = useState(defaultRecapHero)
  const [personalityName, setPersonalityName] = useState('')
  const [identity, setIdentity] = useState('hidden')
  const [selections, setSelections] = useState(defaultSelections)

  const availableTraits = traits ?? (summary.summaryPersona ? [summary.summaryPersona] : [])
  const trait = availableTraits.find(({ name }) => name === personalityName) ?? availableTraits[0]
  const personality = trait ? { id: 'personality', label: trait.line, value: trait.name } : undefined
  const stats = shareStats(cards, payload, identities)
  const returnHeroes = returnHeroIds.flatMap((id) => stats.find((stat) => stat.id === id) ?? [])
  const numericHero = returnHeroes.find(({ id }) => id === numericHeroId) ?? returnHeroes[0]
  const returnFirst = style === 'return' && Boolean(numericHero)
  const hero = returnFirst ? numericHero : personality
  const selectionKey = hero?.id ?? 'personality'
  const cap = returnFirst ? 2 : 3
  const options = stats.filter(({ id }) => id !== hero?.id)
  const slotOptions = Array.from({ length: cap }, (_, index) =>
    options.find(({ id }) => id === selections[selectionKey]?.[index])
  )
  const bundle = Boolean(payload.addresses?.length)
  const shareEnsName = !bundle ? normalizedShareEnsName(ensName) : undefined
  const shownIdentity = identity === 'ens' && !shareEnsName ? 'wallet' : identity
  const walletLabel =
    shownIdentity === 'hidden'
      ? undefined
      : shownIdentity === 'ens' && shareEnsName
        ? shareEnsName
        : bundle
          ? sharedBundleWalletLabel
          : shortAddress(payload.address)

  const identityOptions = [
    { id: 'hidden', label: 'Hidden' },
    { id: 'wallet', label: bundle ? 'Show bundle' : 'Address' },
    ...(shareEnsName ? [{ id: 'ens', label: 'ENS' }] : [])
  ]
  const poster = (
    <RecapPoster
      summary={summary}
      persona={trait}
      hero={hero}
      secondaryPersona={returnFirst ? personality : undefined}
      selected={slotOptions}
      walletLabel={walletLabel}
      sideStats={returnFirst}
    />
  )

  const selection: TRecapShareSelection = {
    wallet: payload.addresses ?? payload.address,
    through: payload.period.end,
    persona: trait?.name,
    hero: hero?.id ?? 'personality',
    stats: slotOptions.map((stat) => stat?.id ?? null),
    identity: !walletLabel ? 'hidden' : shownIdentity === 'ens' ? { name: walletLabel } : 'address'
  }
  const shareBody = JSON.stringify(selection)
  const imageFilename = `yearn-wrapped-${summary.note}.png`

  useEffect(() => {
    if (!sharing || !navigator.share || !navigator.canShare) return
    const currentPoster = modalPreview.current?.querySelector<HTMLElement>('.custom-summary-poster')
    if (!currentPoster) return

    // Have the PNG ready before the tap so native sharing keeps its user activation.
    let current = true
    void document.fonts.ready
      .then(() => (current ? renderRecapPosterImage(currentPoster) : undefined))
      .then((blob) => {
        if (current && blob) {
          nativeShareImage.current = {
            selection: shareBody,
            file: new File([blob], imageFilename, { type: 'image/png' })
          }
        }
      })
      .catch(() => {}) // The recap link remains shareable if PNG generation fails.
    return () => {
      current = false
      nativeShareImage.current = null
    }
  }, [sharing, shareBody, imageFilename])
  const image = async () => {
    const currentPoster = (modalPreview.current ?? frame.current)?.querySelector<HTMLElement>('.custom-summary-poster')
    if (!currentPoster) throw new Error('Card is unavailable.')
    return renderRecapPosterImage(currentPoster)
  }
  const perform = async (action: () => Promise<unknown>, success: string, failure: string) => {
    setFeedback('')
    setManualLink('')
    try {
      await action()
      setFeedback(success)
    } catch {
      setFeedback(failure)
    }
  }

  const existingLink = () => {
    const cached = savedLink.current
    return cached?.selection === shareBody ? cached.url : undefined
  }

  const createLink = async (): Promise<URL | undefined> => {
    setManualLink('')
    setFeedback('Creating link…')
    setCreatingLink(true)
    try {
      const response = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: shareBody
      })
      const result: { id?: unknown; error?: unknown } = await response.json()
      if (!response.ok && typeof result.error === 'string') {
        setFeedback(result.error)
        return undefined
      }
      if (!response.ok || typeof result.id !== 'string' || !shareIdPattern.test(result.id)) {
        throw new Error('Invalid share response')
      }
      const url = new URL('/s/' + result.id, window.location.origin)
      savedLink.current = { selection: shareBody, url }
      setFeedback('')
      return url
    } catch {
      setFeedback('Could not create a short link. Try again or share an image.')
      return undefined
    } finally {
      setCreatingLink(false)
    }
  }

  const copyLink = async () => {
    setFeedback('')
    setManualLink('')
    const pendingLink = Promise.resolve(existingLink() ?? createLink())

    // Start the clipboard write on the click while the browser still has user activation.
    const clipboard = navigator.clipboard
    const copied =
      typeof ClipboardItem !== 'undefined' && clipboard?.write
        ? clipboard
            .write([
              new ClipboardItem({
                'text/plain': pendingLink.then((url) => {
                  if (!url) throw new Error('Share link unavailable')
                  return new Blob([url.href], { type: 'text/plain' })
                })
              })
            ])
            .then(
              () => true,
              () => false
            )
        : false
    const url = await pendingLink
    if (!url) return
    try {
      if (!(await copied)) await navigator.clipboard.writeText(url.href)
      setFeedback('Link copied.')
    } catch {
      setManualLink(url.href)
      setFeedback('Copy the link below.')
    }
  }

  const shareNatively = async () => {
    if (!navigator.share) return copyLink()

    setFeedback('')
    setManualLink('')
    const url = existingLink() ?? (await createLink())
    if (!url) return
    if (navigator.userActivation?.isActive === false) {
      setManualLink(url.href)
      setFeedback('Link ready. Tap Share again.')
      return
    }
    const link = { title: 'Yearn Wrapped', url: url.href }
    const cached = nativeShareImage.current
    const withImage = cached?.selection === shareBody ? { ...link, files: [cached.file] } : link
    if (navigator.canShare?.(link) === false) return copyLink()

    try {
      await navigator.share(navigator.canShare?.(withImage) ? withImage : link)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setManualLink(url.href)
        setFeedback('Could not open sharing. Copy the link below or save an image.')
      }
    }
  }

  const postOnX = async () => {
    const cached = existingLink()
    if (cached) {
      window.open(xShareUrl(cached), '_blank', 'noopener,noreferrer')
      return
    }
    // Reserve the tab on the click so the asynchronous save cannot trigger the popup blocker.
    const popup = window.open('about:blank', '_blank')
    if (popup) popup.opener = null
    const url = await createLink()
    if (!url) {
      popup?.close()
      return
    }
    if (popup && !popup.closed) {
      popup.location.replace(xShareUrl(url))
    } else {
      setManualLink(url.href)
      setFeedback('Link ready. Select Post on X again.')
    }
  }

  const shareActions = (
    <>
      <button className="recap-post-x" type="button" disabled={creatingLink} onClick={() => void postOnX()}>
        Post on X
      </button>
      <button
        className="recap-native-share"
        type="button"
        aria-label="Share card"
        disabled={creatingLink}
        onClick={() => void shareNatively()}
      >
        <ShareActionIcon icon="share" />
      </button>
      <button
        type="button"
        aria-label="Save image"
        onClick={() =>
          void perform(
            async () => {
              const url = URL.createObjectURL(await image())
              const link = document.createElement('a')
              link.href = url
              link.download = imageFilename
              link.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 1000)
            },
            'Download started.',
            'Could not download the image.'
          )
        }
      >
        <ShareActionIcon icon="save" className="recap-share-icon" />
        <span className="recap-share-label">Save image</span>
      </button>
      {typeof ClipboardItem !== 'undefined' && (
        <button
          type="button"
          aria-label="Copy image"
          onClick={() =>
            void perform(
              () => navigator.clipboard.write([new ClipboardItem({ 'image/png': image() })]),
              'Image copied.',
              'Could not copy the image. Try Save image instead.'
            )
          }
        >
          <ShareActionIcon icon="copy" className="recap-share-icon" />
          <span className="recap-share-label">Copy image</span>
        </button>
      )}
      <button type="button" aria-label="Copy link" disabled={creatingLink} onClick={() => void copyLink()}>
        <ShareActionIcon icon="link" className="recap-share-icon" />
        <span className="recap-share-label">Copy link</span>
      </button>
      <div className="recap-style-feedback" role="status">
        {feedback}
        {manualLink && (
          <input aria-label="Share link" readOnly value={manualLink} onFocus={(event) => event.target.select()} />
        )}
      </div>
    </>
  )

  const styleTabs = (
    <fieldset className="recap-style-tabs" aria-label="Choose style">
      <span>Choose style:</span>
      <button
        type="button"
        aria-pressed={!returnFirst}
        onClick={() => {
          setStyle('personality')
        }}
      >
        Personality focused
      </button>
      <button
        type="button"
        aria-pressed={returnFirst}
        disabled={!numericHero}
        onClick={() => {
          setStyle('return')
        }}
      >
        Return focused
      </button>
    </fieldset>
  )
  const cardOptions = (
    <aside className="custom-summary-controls recap-style-settings-body" aria-label="Card options">
      <fieldset>
        <legend className="recap-visibility-legend">Wallet visibility</legend>
        <div className="recap-identity-toggle">
          {identityOptions.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={shownIdentity === id} onClick={() => setIdentity(id)}>
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      {returnFirst && numericHero && (
        <PromptSelect
          prompt="Change hero value"
          value={numericHero.id}
          onChange={setNumericHeroId}
          options={returnHeroes}
        />
      )}
      {availableTraits.length > 1 && (
        <PromptSelect
          prompt="Change personality"
          value={trait?.name ?? ''}
          onChange={setPersonalityName}
          options={availableTraits.map(({ name }, index) => ({
            id: name,
            label: index === 0 ? `${name} (primary)` : name
          }))}
        />
      )}
      <fieldset aria-label="Secondary stats">
        {statSlotIds.slice(0, cap).map((slot, index) => (
          <PromptSelect
            key={slot}
            prompt={`Change stat ${index + 1}`}
            value={slotOptions[index]?.id ?? ''}
            onChange={(id) => {
              setSelections({
                ...selections,
                [selectionKey]: slotOptions.map((stat, position) => (position === index ? id : (stat?.id ?? '')))
              })
            }}
            options={[
              { id: '', label: 'None' },
              ...options.map(({ id, label }) => ({
                id,
                label,
                disabled: slotOptions.some((stat, position) => position !== index && stat?.id === id)
              }))
            ]}
          />
        ))}
      </fieldset>
    </aside>
  )
  const closeShare = () => {
    if (onShareClose) onShareClose()
    else setMobileShareOpen(false)
    setFeedback('')
    setManualLink('')
  }
  const shareModal = sharing ? (
    <dialog
      ref={dialog}
      className="share-builder recap-share-dialog"
      aria-labelledby={dialogTitleId}
      onCancel={(event) => {
        event.preventDefault()
        closeShare()
      }}
    >
      <header className="share-builder-header">
        <h2 id={dialogTitleId}>Share your summary</h2>
        <button className="share-builder-close" type="button" aria-label="Close share summary" onClick={closeShare}>
          ×
        </button>
      </header>
      <div
        className="share-builder-body"
        onScroll={(event) =>
          event.currentTarget.querySelector<HTMLElement>('.recap-prompt-menu:popover-open')?.hidePopover()
        }
      >
        <div className="recap-share-preview" ref={modalPreview}>
          {poster}
        </div>
        {styleTabs}
        {cardOptions}
        <footer className="recap-style-share-actions recap-share-actions">{shareActions}</footer>
      </div>
    </dialog>
  ) : null

  if (onShareClose) return shareModal

  if (inStory) {
    return (
      <div className="recap-style-slide" data-editing={editing || undefined}>
        <div className="recap-style-actions">
          {!editing && (
            <button
              className="recap-share-trigger recap-style-desktop-trigger"
              type="button"
              aria-expanded={false}
              onClick={() => setEditing(true)}
            >
              Customize and share card
            </button>
          )}
          <button
            className="recap-share-trigger recap-style-mobile-trigger"
            type="button"
            aria-haspopup="dialog"
            onClick={() => setMobileShareOpen(true)}
          >
            Customize and share card
          </button>
          <a className="recap-share-trigger recap-new-wallet" href="/">
            Wrap new wallet
          </a>
        </div>
        <div className="recap-poster-stage">
          <div className="recap-poster-frame" ref={frame}>
            {editing && (
              <>
                {styleTabs}
                <button
                  className="recap-style-close"
                  type="button"
                  aria-label="Close card editor"
                  onClick={() => {
                    setEditing(false)
                    setFeedback('')
                    setManualLink('')
                    requestAnimationFrame(() =>
                      frame.current
                        ?.closest('.recap-style-slide')
                        ?.querySelector<HTMLButtonElement>('.recap-style-desktop-trigger')
                        ?.focus()
                    )
                  }}
                >
                  ×
                </button>
              </>
            )}
            {poster}
            {editing && (
              <>
                <div className="recap-style-settings">{cardOptions}</div>
                <div className="recap-style-share-actions recap-style-card-actions">{shareActions}</div>
              </>
            )}
          </div>
        </div>
        {shareModal}
      </div>
    )
  }

  return null
}
