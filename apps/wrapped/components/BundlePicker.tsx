'use client'

import {
  bundleShareHash,
  normalizeSavedWallet,
  PORTFOLIO_BUNDLE_STORAGE_KEY,
  parseBundleShare,
  parsePortfolioBundles,
  type TBundleSnapshot,
  type TPortfolioBundle
} from '@yearn/wallet-ui/portfolioBundles'
import { useRef, useState } from 'react'

export function BundlePicker({ onSelect }: { onSelect?: () => void } = {}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [bundles, setBundles] = useState<TPortfolioBundle[]>([])
  const [error, setError] = useState('')

  function showPicker() {
    try {
      const savedBundles = parsePortfolioBundles(window.localStorage.getItem(PORTFOLIO_BUNDLE_STORAGE_KEY))
      setBundles(savedBundles.filter(({ wallets }) => wallets.length > 0))
    } catch {
      setBundles([])
    }
    setError('')
    dialog.current?.showModal()
  }

  function start(bundle: TBundleSnapshot) {
    dialog.current?.close()
    onSelect?.()
    window.location.assign('/#' + bundleShareHash(bundle))
  }

  return (
    <>
      <button type="button" className="entry-bundle-trigger" onClick={showPicker} aria-haspopup="dialog">
        Use a wallet bundle
      </button>
      <dialog ref={dialog} className="bundle-picker" aria-labelledby="bundle-picker-heading">
        <div className="bundle-picker-heading">
          <h2 id="bundle-picker-heading">Wallet bundles</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close wallet bundles">
            ×
          </button>
        </div>
        {bundles.length > 0 && (
          <ul aria-label="Saved bundles">
            {bundles.map((bundle) => (
              <li key={bundle.id}>
                <button type="button" onClick={() => start(bundle)}>
                  <strong>{bundle.name}</strong>
                  <span>
                    {bundle.wallets.length} {bundle.wallets.length === 1 ? 'wallet' : 'wallets'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const value = String(data.get('wallets') ?? '').trim()
            const url = URL.parse(value)
            if (url) {
              const shared = new URLSearchParams(url.hash.slice(1)).get('bundle')
              const bundle = shared ? parseBundleShare(shared) : null
              if (bundle) start(bundle)
              else setError('Paste a valid bundle link from Yearn Portfolio.')
              return
            }

            const addresses = value.split(/[\s,]+/).map(normalizeSavedWallet)
            if (!addresses.every((address) => address !== null)) {
              setError('Enter valid wallet addresses, separated by spaces or commas.')
              return
            }
            const wallets = [...new Set(addresses)]
            if (wallets.length < 2) {
              setError('Enter at least two different wallet addresses.')
              return
            }
            start({ name: String(data.get('name') ?? '').trim() || 'Wallet bundle', wallets })
          }}
        >
          <label htmlFor="bundle-wallets">Portfolio share link or wallet addresses</label>
          <textarea
            id="bundle-wallets"
            name="wallets"
            rows={3}
            required
            aria-describedby="bundle-wallets-hint"
            placeholder="https://yearn.fi/portfolio#bundle=… or 0x…"
          />
          <p className="bundle-picker-hint" id="bundle-wallets-hint">
            Use “Copy share link” in{' '}
            <a href="https://yearn.fi/portfolio" target="_blank" rel="noreferrer">
              Yearn Portfolio
            </a>
            , or separate addresses with spaces or commas.
          </p>
          <label htmlFor="bundle-name">Bundle name (optional)</label>
          <input id="bundle-name" name="name" maxLength={100} />
          {error && <p role="alert">{error}</p>}
          <button className="primary" type="submit">
            View bundle recap
          </button>
        </form>
      </dialog>
    </>
  )
}
