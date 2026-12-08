'use client'
import { xShareUrl } from '@wrapped/lib/shareLayout'
import { useEffect, useRef, useState } from 'react'

const actionIcons = {
  save: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
  copy: 'M8 7H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3 M10 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
  share: 'M12 15V3m-4 4 4-4 4 4M7 10H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 1 0 6 6l2-2'
}

function ShareActionButton({
  icon,
  label,
  confirmation,
  disabled,
  onAction
}: {
  icon: keyof typeof actionIcons
  label: string
  confirmation: string
  disabled?: boolean
  onAction: () => Promise<boolean>
}) {
  const [completed, setCompleted] = useState(0)
  useEffect(() => {
    if (!completed) return
    const timeout = window.setTimeout(() => setCompleted(0), 1400)
    return () => window.clearTimeout(timeout)
  }, [completed])
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={disabled}
        data-completed={completed ? true : undefined}
        onClick={async () => {
          if (await onAction()) setCompleted((count) => count + 1)
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={completed ? 'm5 12 4 4L19 6' : actionIcons[icon]} />
        </svg>
      </button>
      <span className="sr-only" role="status">
        {completed ? confirmation : ''}
      </span>
    </>
  )
}

export function ShareSheet({
  filePromise,
  cardId,
  profileHref,
  bundle,
  onClose
}: {
  filePromise: Promise<File>
  cardId: string
  profileHref: string
  bundle: boolean
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [image, setImage] = useState<{ file: File; url: string }>()
  const file = image?.file
  const [status, setStatus] = useState('')
  useEffect(() => {
    const el = dialog.current
    let cancelled = false
    let previewUrl: string | undefined
    el?.showModal()
    filePromise.then(
      (file) => {
        if (cancelled) return
        previewUrl = URL.createObjectURL(file)
        setImage({ file, url: previewUrl })
      },
      () => {
        if (!cancelled) setStatus('Couldn’t prepare the image.')
      }
    )
    return () => {
      cancelled = true
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      el?.close()
    }
  }, [filePromise])
  const link = new URL(window.location.href)
  link.searchParams.set('card', cardId)
  const x = xShareUrl(new URL(profileHref, link.origin))
  const fc = new URL('https://warpcast.com/~/compose')
  fc.searchParams.set('text', 'My Yearn Wrapped')
  fc.searchParams.append('embeds[]', link.href)
  const native = file && { files: [file], title: 'Yearn Wrapped', ...(bundle ? {} : { url: link.href }) }
  const perform = async (fn: () => void | Promise<void>) => {
    setStatus('')
    try {
      await fn()
      return true
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'AbortError'
          ? 'Sharing cancelled.'
          : 'Couldn’t finish this action. Please try again.'
      )
      return false
    }
  }
  return (
    <dialog ref={dialog} className="share-sheet" aria-labelledby="share-title" onCancel={onClose}>
      <header>
        <h2 id="share-title">{cardId === 'summary' ? 'Share your summary' : 'Share this card'}</h2>
        <button type="button" aria-label="Close share sheet" onClick={onClose}>
          ×
        </button>
      </header>
      {image && (
        // biome-ignore lint/performance/noImgElement: This URL displays the exact locally generated PNG.
        <img className="share-image-preview" src={image.url} alt="Yearn Wrapped share preview" />
      )}
      {!bundle && (
        <div className="share-links">
          <a href={x} target="_blank" rel="noreferrer">
            Post on X ↗
          </a>
          <a href={fc.href} target="_blank" rel="noreferrer">
            Post on Farcaster ↗
          </a>
        </div>
      )}
      <div className="share-actions">
        <ShareActionButton
          icon="save"
          label="Save image"
          confirmation="Download started."
          disabled={!file}
          onAction={() =>
            file
              ? perform(() => {
                  const url = URL.createObjectURL(file)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = file.name
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(url), 30_000)
                })
              : Promise.resolve(false)
          }
        />
        {typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && (
          <ShareActionButton
            icon="copy"
            label="Copy image"
            confirmation="Image copied."
            disabled={!file}
            onAction={() =>
              file
                ? perform(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]))
                : Promise.resolve(false)
            }
          />
        )}
        {native && navigator.canShare?.(native) && (
          <ShareActionButton
            icon="share"
            label="Share"
            confirmation="Shared."
            onAction={() => perform(() => navigator.share(native))}
          />
        )}
        {!bundle && (
          <ShareActionButton
            icon="link"
            label="Copy link"
            confirmation="Link copied."
            onAction={() => perform(() => navigator.clipboard.writeText(link.href))}
          />
        )}
      </div>
      <p className="share-status" role="status">
        {status || (file ? '' : 'Preparing image…')}
      </p>
    </dialog>
  )
}
