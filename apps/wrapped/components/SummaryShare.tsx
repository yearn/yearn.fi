'use client'

import { renderBentoPoster, type TBentoPoster } from '@wrapped/lib/bentoPoster'
import { shortAddress, type TCard } from '@wrapped/lib/cards'
import { readShareLayout, type TShareLayout, writeShareLayout, xShareUrl } from '@wrapped/lib/shareLayout'
import { shareStats } from '@wrapped/lib/shareStats'
import { bundleShareHash, normalizeSavedWallet } from '@yearn/wallet-ui/portfolioBundles'
import type { TVaultIdentity, TWrapped } from '@yearn/wrapped-contract'
import { useEffect, useMemo, useRef, useState } from 'react'

type TPreview = { data: TBentoPoster; src: string | null }

export function SummaryShare({
  cards,
  payload,
  identities,
  name,
  isDemo,
  sharedLayout,
  onLayoutChange,
  open,
  onOpen,
  onClose
}: {
  cards: readonly TCard[]
  payload: TWrapped
  identities?: readonly TVaultIdentity[]
  name?: string
  isDemo: boolean
  sharedLayout: string | null
  onLayoutChange: (layout: string) => void
  open: boolean
  onOpen: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const availableStats = useMemo(
    () => shareStats(cards, payload, identities, isDemo),
    [cards, payload, identities, isDemo]
  )
  const layout = useMemo(() => readShareLayout(sharedLayout, availableStats), [sharedLayout, availableStats])
  const [preview, setPreview] = useState<TPreview>()
  const [manualLink, setManualLink] = useState('')
  const personaCard = cards.find(({ id }) => id === 'persona')
  const bundle = Boolean(payload.addresses?.length)
  const displayName =
    name?.trim() || (isDemo ? 'Demo wallet' : bundle ? 'Wallet bundle' : shortAddress(payload.address))
  const year = payload.period.end.slice(0, 4)
  const data = useMemo<TBentoPoster>(
    () => ({
      identity: layout.identity ? displayName : '',
      year,
      isDemo,
      persona: layout.persona && personaCard ? { name: personaCard.value, art: personaCard.personaArt } : undefined,
      stats: availableStats.filter(({ id }) => layout.statIds.includes(id))
    }),
    [availableStats, displayName, isDemo, layout, personaCard, year]
  )

  // Render one image for both previews and the download. A superseded render
  // can finish offscreen without replacing a newer selection.
  useEffect(() => {
    const pending = new AbortController()
    const canvas = document.createElement('canvas')
    void renderBentoPoster(canvas, data)
      .then(() => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')))
      .then(
        (blob) => {
          if (!pending.signal.aborted) setPreview({ data, src: blob ? URL.createObjectURL(blob) : null })
        },
        () => {
          if (!pending.signal.aborted) setPreview({ data, src: null })
        }
      )
    return () => pending.abort()
  }, [data])

  useEffect(() => {
    const src = preview?.src
    return () => {
      if (src) URL.revokeObjectURL(src)
    }
  }, [preview?.src])

  useEffect(() => {
    const element = dialog.current
    if (!open || !element) return
    element.showModal()
    return () => element.close()
  }, [open])

  const choose = (next: TShareLayout) => {
    setManualLink('')
    onLayoutChange(writeShareLayout(next))
  }

  const shareLink = () => {
    const url = new URL(window.location.pathname, window.location.origin)
    if (isDemo) {
      url.searchParams.set('demo', '1')
    } else if (payload.addresses?.length) {
      const wallets = payload.addresses.flatMap((address) => normalizeSavedWallet(address) ?? [])
      url.hash = bundleShareHash({ name: layout.identity ? displayName : 'Wallet bundle', wallets })
    } else {
      url.searchParams.set('address', payload.address)
      if (layout.identity && name?.trim()) url.searchParams.set('name', name.trim())
    }
    url.searchParams.set('card', 'summary')
    url.searchParams.set('poster', writeShareLayout(layout))
    return url
  }

  const copyLink = async () => {
    const url = shareLink()
    try {
      await navigator.clipboard.writeText(url.href)
      setManualLink('')
    } catch {
      setManualLink(url.href)
    }
  }

  const currentImage = preview?.data === data ? preview.src : undefined
  const rendering = currentImage === undefined
  const imageError = currentImage === null ? 'Couldn’t create the image.' : ''
  const imageAlt = preview?.src
    ? [
        `Yearn Wrapped ${preview.data.year}`,
        preview.data.identity,
        preview.data.persona?.name,
        ...preview.data.stats.map(({ label, value, detail }) => `${label}: ${value}${detail ? ` · ${detail}` : ''}`)
      ]
        .filter(Boolean)
        .join('. ')
    : ''
  return (
    <>
      <header className="story-visual-title">
        <h1>
          Your year with {/* biome-ignore lint/performance/noImgElement: serve the static SVG wordmark directly. */}
          <img className="summary-typemark" src="/yearn-text.svg" alt="Yearn" />
        </h1>
      </header>
      <div className="bento-summary">
        {preview?.src ? (
          // biome-ignore lint/performance/noImgElement: preview is a local PNG generated by the builder.
          <img
            className="bento-summary-canvas"
            src={preview.src}
            alt={imageAlt}
            aria-busy={rendering}
            width={1200}
            height={1500}
          />
        ) : rendering ? (
          <div className="bento-summary-canvas bento-image-placeholder" aria-hidden="true" />
        ) : (
          <p className="bento-summary-canvas" role="status">
            {imageError}
          </p>
        )}
        <button className="bento-share-trigger" type="button" aria-haspopup="dialog" onClick={onOpen}>
          Customize and share
        </button>
      </div>
      <dialog ref={dialog} className="share-builder" aria-labelledby="share-builder-title" onCancel={onClose}>
        {open && (
          <>
            <header className="share-builder-header">
              <h2 id="share-builder-title">Build your share image</h2>
              <button className="share-builder-close" type="button" aria-label="Close share builder" onClick={onClose}>
                ×
              </button>
            </header>
            <div className="share-builder-body">
              <div className="share-builder-preview" aria-busy={rendering}>
                {imageError ? (
                  <p role="alert">{imageError}</p>
                ) : preview?.src ? (
                  // biome-ignore lint/performance/noImgElement: preview is a local PNG generated by the builder.
                  <img src={preview.src} alt={imageAlt} width={1200} height={1500} />
                ) : (
                  <div className="bento-image-placeholder" aria-hidden="true" />
                )}
              </div>
              <div className="share-builder-controls">
                {availableStats.length > 0 && (
                  <fieldset className="share-builder-section">
                    <legend>Stats on the image</legend>
                    <div className="share-builder-toggles share-builder-stat-toggles">
                      {availableStats.map(({ id, label, value, detail }) => {
                        const checked = layout.statIds.includes(id)
                        return (
                          <label key={id}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={({ target }) =>
                                choose({
                                  ...layout,
                                  statIds: target.checked
                                    ? [...layout.statIds, id]
                                    : layout.statIds.filter((stat) => stat !== id)
                                })
                              }
                            />
                            <span>
                              {label}
                              {detail && <small className="share-builder-stat-detail">{detail}</small>}
                            </span>
                            <strong>{value}</strong>
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>
                )}
                <fieldset className="share-builder-section">
                  <legend>Details</legend>
                  <div className="share-builder-toggles">
                    {(
                      [
                        { key: 'identity', label: bundle ? 'Bundle name' : 'ENS or wallet address', available: true },
                        { key: 'persona', label: 'Yearn personality', available: Boolean(personaCard) }
                      ] as const
                    )
                      .filter(({ available }) => available)
                      .map(({ key, label }) => (
                        <label key={key}>
                          <input
                            type="checkbox"
                            checked={layout[key]}
                            onChange={(event) => choose({ ...layout, [key]: event.target.checked })}
                          />
                          {label}
                        </label>
                      ))}
                  </div>
                </fieldset>
                {manualLink && (
                  <label className="share-builder-manual-link">
                    Copy this link
                    <input readOnly value={manualLink} onFocus={(event) => event.target.select()} />
                  </label>
                )}
              </div>
            </div>
            <footer className="share-builder-actions">
              <a
                className="share-builder-primary"
                href={currentImage || undefined}
                download={`yearn-wrapped-${year}.png`}
                aria-disabled={!currentImage}
              >
                Download PNG
              </a>
              <button
                type="button"
                title={bundle ? 'Includes all wallet addresses in the bundle' : undefined}
                onClick={() => void copyLink()}
              >
                Copy share link
              </button>
              <button
                type="button"
                title={bundle ? 'Includes all wallet addresses in the bundle' : undefined}
                onClick={() => window.open(xShareUrl(shareLink()), '_blank', 'noopener,noreferrer')}
              >
                Share on
                <span className="share-builder-x-icon" aria-hidden="true" />
              </button>
            </footer>
          </>
        )}
      </dialog>
    </>
  )
}
