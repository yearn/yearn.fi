'use client'

import { useMutation } from '@tanstack/react-query'
import { bundleRecapPath, readBundleLink, saveBundleToPortfolio } from '@wrapped/lib/bundlePicker'
import { formatWalletAddress } from '@yearn/wallet-ui/connectors'
import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import {
  findBundleBySnapshot,
  normalizeSavedWallet,
  PORTFOLIO_BUNDLE_STORAGE_KEY,
  parseSavedPortfolio,
  type TBundleSnapshot,
  type TPortfolioBundle,
  type TSavedPortfolio,
  type TWalletNames
} from '@yearn/wallet-ui/portfolioBundles'
import { MAX_WRAPPED_BUNDLE_WALLETS, wrappedBundleSizeMessage } from '@yearn/wrapped-contract'
import { useId, useRef, useState } from 'react'
import type { Address } from 'viem'
import { mainnet } from 'viem/chains'
import { useAccount, usePublicClient } from 'wagmi'

type TBundleDraft = TBundleSnapshot & { id?: string }
const newBundle: TBundleDraft = { name: 'New bundle', wallets: [] }

function readSavedPortfolio(): TSavedPortfolio {
  try {
    return parseSavedPortfolio(window.localStorage.getItem(PORTFOLIO_BUNDLE_STORAGE_KEY))
  } catch {
    return parseSavedPortfolio(null)
  }
}

function BundleWalletList({
  wallets,
  walletNames,
  onRemove
}: {
  wallets: Address[]
  walletNames: TWalletNames
  onRemove?: (wallet: Address) => void
}) {
  return (
    <ul aria-label="Wallets in this bundle">
      {wallets.map((wallet) => (
        <li key={wallet}>
          <span title={wallet}>{walletNames[wallet] ?? formatWalletAddress(wallet)}</span>
          {onRemove && (
            <button
              className="bundle-picker-remove"
              type="button"
              aria-label={`Remove ${wallet}`}
              onClick={() => onRemove(wallet)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />
              </svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

function BundleEditor({
  initial,
  creating,
  portfolio,
  onSave,
  onCancel
}: {
  initial: TBundleDraft
  creating: boolean
  portfolio: TSavedPortfolio
  onSave: (bundle: TBundleDraft) => void
  onCancel: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(initial)
  const [walletInput, setWalletInput] = useState('')
  const [walletNotice, setWalletNotice] = useState('')
  const { address } = useAccount()
  const connected = address && normalizeSavedWallet(address)
  const client = usePublicClient({ chainId: mainnet.id })
  const eligibleWallets = portfolio.wallets.filter((wallet) => wallet !== connected && !draft.wallets.includes(wallet))

  function addWallet(wallet: Address) {
    if (draft.wallets.includes(wallet)) {
      setWalletNotice('This wallet is already in the bundle.')
      return
    }
    if (draft.wallets.length >= MAX_WRAPPED_BUNDLE_WALLETS) {
      setWalletNotice(wrappedBundleSizeMessage)
      return
    }
    setWalletNotice('')
    setDraft((current) => ({ ...current, wallets: [...new Set([...current.wallets, wallet])] }))
  }

  const resolveWallet = useMutation({
    mutationFn: async (input: string) => {
      const wallet = normalizeSavedWallet(input)
      if (wallet) return wallet
      if (!input.includes('.') || !client) throw Error('Enter a wallet address or ENS name.')
      const result = await resolveEnsAddress(client, input).catch(() => {
        throw Error('ENS is temporarily unavailable. Try a wallet address.')
      })
      const resolved = result.address && normalizeSavedWallet(result.address)
      if (!resolved) throw Error('No wallet address was found for this ENS name.')
      return resolved
    },
    onSuccess: (wallet) => {
      addWallet(wallet)
      setWalletInput('')
    }
  })

  return (
    <div className="bundle-editor">
      <div className="bundle-picker-field">
        <label htmlFor={`${id}-name`}>Bundle name</label>
        <input
          id={`${id}-name`}
          value={draft.name}
          placeholder={newBundle.name}
          maxLength={64}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </div>
      <div className="bundle-picker-wallets">
        <form
          className="bundle-picker-field"
          onSubmit={(event) => {
            event.preventDefault()
            if (walletInput.trim()) resolveWallet.mutate(walletInput.trim())
          }}
        >
          <label htmlFor={`${id}-wallet`}>Wallet address or ENS name</label>
          <div className="bundle-picker-row">
            <input
              id={`${id}-wallet`}
              value={walletInput}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={255}
              placeholder="0x… or name.eth"
              disabled={resolveWallet.isPending}
              onChange={(event) => {
                setWalletInput(event.target.value)
                resolveWallet.reset()
                setWalletNotice('')
              }}
            />
            <button type="submit" disabled={!walletInput.trim() || resolveWallet.isPending}>
              {resolveWallet.isPending ? 'Adding…' : 'Add wallet'}
            </button>
          </div>
          {resolveWallet.error && <p role="alert">{resolveWallet.error.message}</p>}
          {walletNotice && <p role="status">{walletNotice}</p>}
        </form>
        {connected && !draft.wallets.includes(connected) && (
          <button type="button" onClick={() => addWallet(connected)}>
            Add connected wallet
          </button>
        )}
        {eligibleWallets.length > 0 && (
          <select
            aria-label="Add saved wallet"
            value=""
            onChange={(event) => {
              const wallet = normalizeSavedWallet(event.target.value)
              if (wallet) addWallet(wallet)
            }}
          >
            <option value="">Add saved wallet</option>
            {eligibleWallets.map((wallet) => (
              <option key={wallet} value={wallet}>
                {portfolio.walletNames[wallet] ?? formatWalletAddress(wallet)}
              </option>
            ))}
          </select>
        )}
        {draft.wallets.length > 0 && (
          <BundleWalletList
            wallets={draft.wallets}
            walletNames={portfolio.walletNames}
            onRemove={(wallet) =>
              setDraft((current) => ({ ...current, wallets: current.wallets.filter((item) => item !== wallet) }))
            }
          />
        )}
      </div>
      <div className="bundle-picker-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="primary"
          type="button"
          disabled={!draft.wallets.length || Boolean(walletInput.trim()) || resolveWallet.isPending}
          onClick={() => onSave({ ...draft, name: draft.name.trim() || newBundle.name })}
        >
          {creating ? 'Create' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}

function BundleMenu({
  initialPortfolio,
  onUse
}: {
  initialPortfolio: TSavedPortfolio
  onUse: (bundle: TBundleSnapshot) => void
}) {
  const id = useId()
  const editor = useRef<HTMLDialogElement>(null)
  const editorTrigger = useRef<HTMLButtonElement>(null)
  const [portfolio, setPortfolio] = useState(initialPortfolio)
  const [selected, setSelected] = useState<TBundleDraft>()
  const [editorState, setEditorState] = useState<{ bundle: TBundleDraft; creating: boolean }>()
  const [linkInput, setLinkInput] = useState('')
  const [linkError, setLinkError] = useState('')
  const [share, setShare] = useState<{ url: string; copied: boolean }>()
  const savedBundles = portfolio.bundles.filter(({ wallets }) => wallets.length > 0)
  const recapPath = selected && bundleRecapPath(selected)
  const oversized = selected && selected.wallets.length > MAX_WRAPPED_BUNDLE_WALLETS
  const currentShare = share && recapPath && new URL(share.url).hash === recapPath.slice(1) ? share : undefined

  function selectBundle(bundle: TBundleDraft | undefined) {
    setSelected(bundle)
    setShare(undefined)
  }

  function openEditor(bundle: TBundleDraft, creating: boolean, trigger: HTMLButtonElement) {
    editorTrigger.current = trigger
    setEditorState({ bundle, creating })
    editor.current?.showModal()
  }

  function saveBundle(draft: TBundleDraft): TPortfolioBundle {
    const bundle = { ...draft, id: draft.id ?? crypto.randomUUID() }
    try {
      const stored = window.localStorage.getItem(PORTFOLIO_BUNDLE_STORAGE_KEY)
      const next = saveBundleToPortfolio(stored === null ? portfolio : parseSavedPortfolio(stored), bundle)
      window.localStorage.setItem(PORTFOLIO_BUNDLE_STORAGE_KEY, JSON.stringify(next))
      setPortfolio(next)
    } catch {
      // Bundles remain usable in the open menu when browser storage is unavailable.
      setPortfolio((current) => saveBundleToPortfolio(current, bundle))
    }
    return bundle
  }

  async function copyLink(path: string) {
    const url = new URL(path, window.location.origin).href
    try {
      await navigator.clipboard.writeText(url)
      setShare({ url, copied: true })
    } catch {
      setShare({ url, copied: false })
    }
  }

  return (
    <>
      <div className="bundle-editor">
        {savedBundles.length > 0 && (
          <div className="bundle-picker-field">
            <label htmlFor={`${id}-saved`}>Saved bundles</label>
            <select
              id={`${id}-saved`}
              value={selected?.id ?? ''}
              onChange={(event) => selectBundle(savedBundles.find(({ id }) => id === event.target.value))}
            >
              {!selected?.id && (
                <option value="" disabled hidden>
                  Choose a saved bundle
                </option>
              )}
              {savedBundles.map((bundle) => (
                <option key={bundle.id} value={bundle.id}>
                  {bundle.name} · {bundle.wallets.length} {bundle.wallets.length === 1 ? 'wallet' : 'wallets'}
                </option>
              ))}
            </select>
          </div>
        )}
        <button
          className="bundle-picker-create"
          type="button"
          onClick={(event) => openEditor(newBundle, true, event.currentTarget)}
        >
          + New bundle
        </button>
        <form
          className="bundle-picker-field"
          onSubmit={(event) => {
            event.preventDefault()
            const bundle = readBundleLink(linkInput)
            if (!bundle) {
              setLinkError(`Paste a valid share link from Yearn Portfolio or Wrapped. ${wrappedBundleSizeMessage}`)
              return
            }
            selectBundle(findBundleBySnapshot(savedBundles, bundle) ?? bundle)
            setLinkInput('')
            setLinkError('')
          }}
        >
          <label htmlFor={`${id}-link`}>Bundle share link</label>
          <div className="bundle-picker-row">
            <input
              id={`${id}-link`}
              value={linkInput}
              placeholder="https://yearn.fi/portfolio#bundle=…"
              onChange={(event) => {
                setLinkInput(event.target.value)
                setLinkError('')
              }}
            />
            <button type="submit" disabled={!linkInput.trim()}>
              Import
            </button>
          </div>
          {linkError && <p role="alert">{linkError}</p>}
          <p className="bundle-picker-hint">Use a share link to import a bundle saved on another site or browser.</p>
        </form>
        {selected && recapPath && (
          <>
            <div className="bundle-picker-wallets">
              {!selected.id && <strong>{selected.name}</strong>}
              <BundleWalletList wallets={selected.wallets} walletNames={portfolio.walletNames} />
            </div>
            {oversized && <p role="status">{wrappedBundleSizeMessage}</p>}
            <div className="bundle-picker-actions">
              <button type="button" onClick={(event) => openEditor(selected, false, event.currentTarget)}>
                Edit bundle
              </button>
              <button type="button" onClick={() => void copyLink(recapPath)}>
                Copy share link
              </button>
              <button
                className="primary"
                type="button"
                disabled={oversized}
                onClick={() => onUse(selected.id ? selected : saveBundle(selected))}
              >
                View bundle recap
              </button>
            </div>
          </>
        )}
        {currentShare && (
          <div className="bundle-picker-field">
            <p role="status">{currentShare.copied ? 'Link copied.' : 'Copy the link below.'}</p>
            {!currentShare.copied && (
              <input
                aria-label="Wrapped bundle link"
                readOnly
                value={currentShare.url}
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
          </div>
        )}
      </div>
      <dialog
        ref={editor}
        className="bundle-picker"
        aria-labelledby={`${id}-editor-heading`}
        onClose={() => {
          setEditorState(undefined)
          editorTrigger.current?.focus()
        }}
      >
        <div className="bundle-picker-heading">
          <h2 id={`${id}-editor-heading`}>{editorState?.creating ? 'Create new bundle' : 'Edit bundle'}</h2>
          <button type="button" onClick={() => editor.current?.close()} aria-label="Close bundle editor">
            ×
          </button>
        </div>
        {editorState && (
          <BundleEditor
            initial={editorState.bundle}
            creating={editorState.creating}
            portfolio={portfolio}
            onCancel={() => editor.current?.close()}
            onSave={(draft) => {
              selectBundle(saveBundle(draft))
              editor.current?.close()
            }}
          />
        )}
      </dialog>
    </>
  )
}

export function BundlePicker({ onSelect }: { onSelect?: () => void } = {}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [portfolio, setPortfolio] = useState<TSavedPortfolio | null>(null)

  function start(bundle: TBundleSnapshot) {
    dialog.current?.close()
    onSelect?.()
    window.location.assign(bundleRecapPath(bundle))
  }

  return (
    <>
      <button
        type="button"
        className="entry-bundle-trigger"
        onClick={() => {
          setPortfolio(readSavedPortfolio())
          dialog.current?.showModal()
        }}
        aria-haspopup="dialog"
      >
        Use a wallet bundle
      </button>
      <dialog
        ref={dialog}
        className="bundle-picker"
        aria-labelledby={id}
        onClose={(event) => {
          if (event.target === event.currentTarget) setPortfolio(null)
        }}
      >
        <div className="bundle-picker-heading">
          <h2 id={id}>Wallet bundles</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close wallet bundles">
            ×
          </button>
        </div>
        {portfolio && <BundleMenu initialPortfolio={portfolio} onUse={start} />}
      </dialog>
    </>
  )
}
