'use client'

import { defaultRecapHero, getRecapPosterStats, RecapPoster } from '@wrapped/components/RecapPoster'
import { shortAddress, type TCard } from '@wrapped/lib/cards'
import type { TWalletPersona } from '@wrapped/lib/persona'
import { renderRecapPosterImage } from '@wrapped/lib/recapPosterImage'
import { sharedRecapHref } from '@wrapped/lib/recapShare'
import { xShareUrl } from '@wrapped/lib/shareLayout'
import { shareStats } from '@wrapped/lib/shareStats'
import type { TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'
import { useEffect, useId, useRef, useState } from 'react'

type TStyle = 'personality' | 'return'
const earnings = 'vault-earnings'
const returnHeroIds: readonly string[] = [defaultRecapHero, earnings]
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
  bundleName,
  isSample = false,
  inStory = false,
  onShareClose
}: {
  cards: readonly TCard[]
  payload: TWrapped
  summary: TCard
  identities?: readonly TVaultIdentity[]
  traits?: readonly TWalletPersona[]
  ensName?: string
  bundleName?: string
  isSample?: boolean
  inStory?: boolean
  onShareClose?: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const modalPreview = useRef<HTMLDivElement>(null)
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
  const [style, setStyle] = useState<TStyle>('personality')
  const [numericHeroId, setNumericHeroId] = useState(defaultRecapHero)
  const [personalityName, setPersonalityName] = useState('')
  const [identity, setIdentity] = useState('hidden')
  const [selections, setSelections] = useState(defaultSelections)

  const availableTraits = traits ?? (summary.summaryPersona ? [summary.summaryPersona] : [])
  const trait = availableTraits.find(({ name }) => name === personalityName) ?? availableTraits[0]
  const personality = trait ? { id: 'personality', label: trait.line, value: trait.name } : undefined
  const stats = shareStats(cards, payload, identities, isSample, Infinity)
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
  const selected = getRecapPosterStats(options, selections[selectionKey] ?? [], cap)
  const selectedIds = selected.map(({ id }) => id)
  const walletLabel =
    identity === 'hidden'
      ? undefined
      : identity === 'ens' && ensName
        ? ensName
        : payload.addresses?.length
          ? bundleName || 'Wallet bundle'
          : shortAddress(payload.address)

  const identityOptions = [
    { id: 'hidden', label: 'Hidden' },
    { id: 'wallet', label: payload.addresses?.length ? 'Bundle name' : 'Address' },
    ...(ensName ? [{ id: 'ens', label: 'ENS' }] : [])
  ]
  const shownIdentity = identity === 'ens' && !ensName ? 'wallet' : identity
  const headlineSelect = returnFirst && (
    <label className="summary-style-select">
      Headline
      <select value={numericHero?.id} onChange={(event) => setNumericHeroId(event.target.value)}>
        {returnHeroes.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )

  const controls = (
    <aside className="custom-summary-controls" aria-label="Card style settings">
      <label className="summary-style-select">
        Card style
        <select
          value={returnFirst ? 'return' : 'personality'}
          onChange={(event) => setStyle(event.target.value as TStyle)}
        >
          <option value="personality">Personality focused</option>
          <option value="return" disabled={!numericHero}>
            Return focused
          </option>
        </select>
      </label>
      {headlineSelect}
      <label className="summary-style-select">
        Personality
        <select
          value={trait !== availableTraits[0] && trait?.name === personalityName ? personalityName : ''}
          disabled={availableTraits.length < 2}
          onChange={(event) => setPersonalityName(event.target.value)}
        >
          <option value="">
            {availableTraits[0]?.name ?? 'Unavailable'}
            {availableTraits[0] ? ' (primary)' : ''}
          </option>
          {availableTraits.slice(1).map(({ name }) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="summary-style-select">
        Wallet identity
        <select
          value={identity === 'ens' && !ensName ? 'wallet' : identity}
          onChange={(event) => setIdentity(event.target.value)}
        >
          <option value="hidden">Hidden</option>
          <option value="wallet">{payload.addresses?.length ? 'Bundle name' : 'Wallet address'}</option>
          {ensName && <option value="ens">ENS name</option>}
        </select>
      </label>
      <fieldset>
        <legend>Secondary stats</legend>
        <p>Choose up to {cap} stats.</p>
        {options.map(({ id, label }) => {
          const checked = selectedIds.includes(id)
          return (
            <label key={id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && selectedIds.length >= cap}
                onChange={() =>
                  setSelections({
                    ...selections,
                    [selectionKey]: checked
                      ? selectedIds.filter((selectedId) => selectedId !== id)
                      : [...selectedIds, id]
                  })
                }
              />
              {label}
            </label>
          )
        })}
      </fieldset>
    </aside>
  )
  const poster = (
    <RecapPoster
      summary={summary}
      format="standard"
      persona={trait}
      hero={hero}
      secondaryPersona={returnFirst ? personality : undefined}
      selected={inStory || sharing ? slotOptions : selected}
      walletLabel={walletLabel}
      sideStats={returnFirst}
    />
  )

  const profileUrl = () =>
    new URL(
      sharedRecapHref({
        year: summary.note,
        persona: trait,
        walletLabel,
        hero,
        selected: slotOptions,
        sideStats: returnFirst
      }),
      window.location.origin
    )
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

  const shareActions = (
    <>
      <button
        className="recap-style-post"
        type="button"
        onClick={() => window.open(xShareUrl(profileUrl()), '_blank', 'noopener,noreferrer')}
      >
        Post on X
      </button>
      <button
        type="button"
        onClick={() =>
          void perform(
            async () => {
              const url = URL.createObjectURL(await image())
              const link = document.createElement('a')
              link.href = url
              link.download = `yearn-wrapped-${summary.note}.png`
              link.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 1000)
            },
            'Download started.',
            'Could not download the image.'
          )
        }
      >
        Save image
      </button>
      {typeof ClipboardItem !== 'undefined' && (
        <button
          type="button"
          onClick={() =>
            void perform(
              () => navigator.clipboard.write([new ClipboardItem({ 'image/png': image() })]),
              'Image copied.',
              'Could not copy the image. Try Save image instead.'
            )
          }
        >
          Copy image
        </button>
      )}
      <button
        type="button"
        onClick={() =>
          void perform(
            async () => {
              const url = profileUrl().href
              try {
                await navigator.clipboard.writeText(url)
              } catch (error) {
                setManualLink(url)
                throw error
              }
            },
            'Link copied.',
            'Copy the link below.'
          )
        }
      >
        Copy link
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
    <div className="recap-style-tabs" role="group" aria-label="Choose style">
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
    </div>
  )
  const cardOptions = (
    <aside className="custom-summary-controls recap-style-settings-body" aria-label="Card options">
      <fieldset>
        <legend>Wallet identity</legend>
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
        {slotOptions.map((option, index) => (
          <PromptSelect
            key={index}
            prompt={`Change stat ${index + 1}`}
            value={option?.id ?? ''}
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
          {editing ? (
            <div className="recap-style-share-actions">{shareActions}</div>
          ) : (
            <button
              className="bento-share-trigger recap-style-desktop-trigger"
              type="button"
              aria-expanded={false}
              onClick={() => setEditing(true)}
            >
              Customize and share card
            </button>
          )}
          <button
            className="bento-share-trigger recap-style-mobile-trigger"
            type="button"
            aria-haspopup="dialog"
            onClick={() => setMobileShareOpen(true)}
          >
            Customize and share card
          </button>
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
            {editing && <div className="recap-style-settings">{cardOptions}</div>}
          </div>
        </div>
        {shareModal}
      </div>
    )
  }

  return (
    <div className="custom-summary-workspace summary-style-workspace">
      {controls}
      <div className="custom-summary-previews">{poster}</div>
    </div>
  )
}
