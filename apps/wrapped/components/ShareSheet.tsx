'use client'
import { useEffect, useRef, useState } from 'react'

export function ShareSheet({
  filePromise,
  cardId,
  bundle,
  onClose
}: {
  filePromise: Promise<File>
  cardId: string
  bundle: boolean
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [file, setFile] = useState<File>()
  const [status, setStatus] = useState('')
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    filePromise.then(setFile, () => setStatus('Couldn’t prepare the image.'))
    return () => el?.close()
  }, [filePromise])
  const link = new URL(window.location.href)
  link.searchParams.set('card', cardId)
  const x = new URL('https://x.com/intent/post')
  const fc = new URL('https://warpcast.com/~/compose')
  x.searchParams.set('text', 'My Yearn Wrapped')
  x.searchParams.set('url', link.href)
  fc.searchParams.set('text', 'My Yearn Wrapped')
  fc.searchParams.append('embeds[]', link.href)
  const native = file && { files: [file], title: 'Yearn Wrapped', ...(bundle ? {} : { url: link.href }) }
  const perform = async (fn: () => Promise<void>, message: string) => {
    try {
      await fn()
      setStatus(message)
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'AbortError'
          ? 'Sharing cancelled.'
          : 'Couldn’t finish this action. Please try again.'
      )
    }
  }
  return (
    <dialog ref={dialog} className="share-sheet" aria-labelledby="share-title" onCancel={onClose}>
      <header>
        <h2 id="share-title">{bundle ? 'Share your summary' : 'Share this card'}</h2>
        <button type="button" aria-label="Close share sheet" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="share-actions">
        {!bundle && (
          <>
            <a href={x.href} target="_blank" rel="noreferrer">
              Post on X ↗
            </a>
            <a href={fc.href} target="_blank" rel="noreferrer">
              Post on Farcaster ↗
            </a>
            <button
              type="button"
              onClick={() => void perform(() => navigator.clipboard.writeText(link.href), 'Link copied.')}
            >
              Copy link
            </button>
          </>
        )}
        <button
          type="button"
          disabled={!file}
          onClick={() => {
            if (!file) return
            const url = URL.createObjectURL(file)
            const a = document.createElement('a')
            a.href = url
            a.download = file.name
            a.click()
            setTimeout(() => URL.revokeObjectURL(url), 30_000)
            setStatus('Image saved.')
          }}
        >
          Save image
        </button>
        {typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && (
          <button
            type="button"
            disabled={!file}
            onClick={() =>
              file &&
              void perform(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]), 'Image copied.')
            }
          >
            Copy image
          </button>
        )}
        {native && navigator.canShare?.(native) && (
          <button type="button" onClick={() => void perform(() => navigator.share(native), 'Shared.')}>
            Share…
          </button>
        )}
      </div>
      <p role="status">{status || (file ? '' : 'Preparing image…')}</p>
    </dialog>
  )
}
