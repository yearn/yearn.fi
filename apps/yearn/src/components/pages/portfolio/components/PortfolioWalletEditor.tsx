import { Portal, Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { PortfolioDropdown, portfolioFieldButtonClassName } from '@pages/portfolio/components/PortfolioDropdown'
import { PortfolioWalletLabel } from '@pages/portfolio/components/PortfolioWalletLabel'
import {
  createBundleShareUrl,
  normalizeSavedWallet,
  prependNewWallets,
  type TPortfolioBundle,
  type TWalletNames
} from '@pages/portfolio/utils/savedWalletPortfolio'
import { useDebouncedCallback, useUnmountEffect } from '@react-hookz/web'
import { Button } from '@shared/components/Button'
import { CompactActionButton } from '@shared/components/CompactActionButton'
import { toolbarButtonClassName } from '@shared/components/toolbarButtonStyles'
import { toast } from '@shared/components/yToast'
import { useWeb3 } from '@shared/contexts/useWeb3'
import { IconCheckmark } from '@shared/icons/IconCheckmark'
import { IconClose } from '@shared/icons/IconClose'
import { IconCopy } from '@shared/icons/IconCopy'
import { IconPlus } from '@shared/icons/IconPlus'
import { IconWallet } from '@shared/icons/IconWallet'
import { cl, truncateHex } from '@shared/utils'
import { useMutation } from '@tanstack/react-query'
import { useWalletDrawer, WalletSurface } from '@yearn/wallet-ui'
import { resolveEnsAddress } from '@yearn/wallet-ui/ens'
import { type ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Address } from 'viem'
import { mainnet } from 'viem/chains'
import { usePublicClient } from 'wagmi'
import { MAX_BUNDLE_NAME_LENGTH, MAX_BUNDLE_WALLETS } from '@/types/portfolioBundles'

function walletInputEntries(value: string): string[] {
  return value.split(/[\s,]+/).filter(Boolean)
}

function usePortfolioWalletInput(onAdd: (wallets: Address[]) => void) {
  const client = usePublicClient({ chainId: mainnet.id })
  const [input, setInput] = useState('')
  const [notice, setNotice] = useState('')
  const inputVersion = useRef(0)
  const entries = walletInputEntries(input)

  useUnmountEffect(() => {
    inputVersion.current += 1
  })

  async function resolveEntries(entries: string[]) {
    return entries.reduce<Promise<{ addresses: Address[]; unresolved: string[] }>>(
      async (previous, entry) => {
        const result = await previous
        const address =
          normalizeSavedWallet(entry) ??
          (entry.includes('.') && client
            ? await resolveEnsAddress(client, entry)
                .then(({ address }) => address && normalizeSavedWallet(address))
                .catch(() => null)
            : null)
        if (address) result.addresses.push(address)
        else result.unresolved.push(entry)
        return result
      },
      Promise.resolve({ addresses: [], unresolved: [] })
    )
  }

  const saveInput = useMutation({ mutationFn: resolveEntries })
  const resolveTypedNames = useDebouncedCallback(
    async (entries: string[], version: number) => {
      if (version !== inputVersion.current) return
      const { addresses, unresolved } = await resolveEntries(entries)
      if (version !== inputVersion.current || !addresses.length) return
      onAdd(addresses)
      setInput(unresolved.join(', '))
    },
    [client, onAdd],
    450
  )

  function updateInput(value: string) {
    const version = ++inputVersion.current
    const entries = walletInputEntries(value)
    const normalized = entries.map(normalizeSavedWallet)
    const addresses = normalized.filter((address) => address !== null)
    const unresolved = entries.filter((_, index) => normalized[index] === null)

    setNotice('')
    if (addresses.length) onAdd(addresses)
    setInput(addresses.length ? unresolved.join(', ') : value)
    if (client && unresolved.some((entry) => entry.includes('.') && !entry.endsWith('.'))) {
      resolveTypedNames(unresolved, version)
    }
  }

  function submit() {
    const version = ++inputVersion.current
    setNotice('')
    saveInput.mutate(entries, {
      onSuccess: ({ addresses, unresolved }) => {
        if (version !== inputVersion.current) return
        if (addresses.length) onAdd(addresses)
        setInput(unresolved.join(', '))
        if (unresolved.length) {
          setNotice('Some entries could not be resolved. Check the addresses or ENS names and try again.')
        }
      }
    })
  }

  return {
    input,
    notice,
    updateInput,
    submit,
    hasEntries: entries.length > 0,
    isPending: saveInput.isPending
  }
}

type TEditablePortfolioNameProps = {
  name: string
  fieldLabel: string
  editLabel: string
  onRename: (name: string) => void
  children: ReactNode
  selector?: boolean
  initiallyEditing?: boolean
}

function EditablePortfolioName({
  name,
  fieldLabel,
  editLabel,
  onRename,
  children,
  selector = false,
  initiallyEditing = false
}: TEditablePortfolioNameProps) {
  const [draft, setDraft] = useState<string | null>(initiallyEditing ? name : null)
  const editButton = useRef<HTMLButtonElement>(null)
  const focusInput = useCallback((input: HTMLInputElement | null) => {
    input?.focus()
    input?.select()
  }, [])

  function finishEditing() {
    const next = draft?.trim()
    if (next !== undefined && next !== name) onRename(next)
    setDraft(null)
  }

  return (
    <div className="relative min-w-0 flex-1">
      {draft !== null ? (
        <input
          ref={focusInput}
          aria-label={fieldLabel}
          className={cl(
            'w-full rounded-md border border-border bg-app text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-primary',
            selector ? 'h-11 pr-12 pl-3' : 'h-8 pr-9 pl-2'
          )}
          maxLength={MAX_BUNDLE_NAME_LENGTH}
          value={draft}
          placeholder={fieldLabel}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => {
            if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) finishEditing()
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Enter') finishEditing()
            else setDraft(null)
            editButton.current?.focus()
          }}
        />
      ) : (
        children
      )}
      <button
        ref={editButton}
        type="button"
        aria-label={draft !== null ? `Done editing ${fieldLabel.toLowerCase()}` : editLabel}
        className={cl(
          'absolute inset-y-0 flex cursor-pointer items-center justify-center rounded-md text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary',
          selector ? 'size-11' : 'size-8',
          selector && draft === null ? 'right-8' : 'right-0'
        )}
        onClick={() => {
          if (draft !== null) finishEditing()
          else setDraft(name)
        }}
      >
        {draft !== null ? (
          <IconCheckmark className="size-4" aria-hidden="true" />
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" />
          </svg>
        )}
      </button>
    </div>
  )
}

function WalletAddForm({
  connected,
  availableWallets,
  walletNames,
  onAdd
}: {
  connected: Address | null
  availableWallets: Address[]
  walletNames: TWalletNames
  onAdd: (wallets: Address[]) => void
}) {
  const { openLoginModal } = useWeb3()
  const inputId = useId()
  const walletInput = usePortfolioWalletInput(onAdd)

  return (
    <form
      className="flex flex-col gap-2 px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        walletInput.submit()
      }}
    >
      {availableWallets.length ? (
        <PortfolioDropdown<Address | ''>
          label="Add saved wallet"
          ariaLabel="Add saved wallet"
          value=""
          onChange={(wallet) => {
            if (wallet) onAdd([wallet])
          }}
          groups={[
            {
              options: availableWallets.map((wallet) => ({
                value: wallet,
                label: <PortfolioWalletLabel wallet={wallet} name={walletNames[wallet]} />
              }))
            }
          ]}
          align="start"
          buttonClassName="w-full"
          variant="field"
        />
      ) : null}
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        <label htmlFor={inputId}>Wallet addresses or ENS names</label>
        <div className="relative">
          <textarea
            id={inputId}
            rows={2}
            className={cl('block w-full resize-y rounded-md border border-border bg-app px-3 py-2 font-normal', {
              'pr-14': !connected
            })}
            placeholder="0x… or name.eth"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={walletInput.input}
            disabled={walletInput.isPending}
            onChange={(event) => walletInput.updateInput(event.target.value)}
          />
          {!connected ? (
            <button
              type="button"
              aria-label="Connect wallet"
              title="Connect wallet"
              className="absolute top-1/2 right-1 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
              disabled={walletInput.isPending}
              data-wallet-entry="portfolio"
              onClick={() => void openLoginModal()}
            >
              <IconWallet className="size-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {walletInput.notice ? (
          <p className="font-normal text-text-secondary" role="status">
            {walletInput.notice}
          </p>
        ) : null}
      </div>
      {walletInput.hasEntries ? (
        <CompactActionButton type="submit" className="self-end" disabled={walletInput.isPending}>
          {walletInput.isPending ? 'Adding…' : 'Add wallets'}
        </CompactActionButton>
      ) : null}
    </form>
  )
}

type TPortfolioWalletListProps = {
  wallets: Address[]
  walletNames: TWalletNames
  connected: Address | null
  savedWallets?: Address[]
  onAdd: (wallets: Address[]) => void
  onRemove: (wallet: Address) => void
  onRename?: (wallet: Address, name: string) => void
}

const walletAddRowClassName =
  'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'

async function copyWalletAddress(wallet: Address) {
  try {
    await navigator.clipboard.writeText(wallet)
    toast({ content: 'Address copied', type: 'success' })
  } catch {
    toast({ content: 'Unable to copy address. Please try again.', type: 'error' })
  }
}

function PortfolioWalletList({
  wallets,
  walletNames,
  connected,
  savedWallets = [],
  onAdd,
  onRemove,
  onRename
}: TPortfolioWalletListProps) {
  const [isAdding, setIsAdding] = useState(false)
  const addFormId = useId()
  const canAddConnectedWallet = connected && !wallets.includes(connected)
  const availableWallets = savedWallets.filter((wallet) => wallet !== connected && !wallets.includes(wallet))

  return (
    <div className="divide-y divide-border rounded-lg border border-border">
      <button
        type="button"
        className={cl(walletAddRowClassName, 'rounded-t-lg')}
        aria-expanded={isAdding}
        aria-controls={isAdding ? addFormId : undefined}
        onClick={() => setIsAdding(!isAdding)}
      >
        Add new wallet
        {isAdding ? (
          <IconClose className="mx-2 shrink-0" />
        ) : (
          <IconPlus className="mx-2 size-4 shrink-0" aria-hidden="true" />
        )}
      </button>
      {canAddConnectedWallet ? (
        <button type="button" title={connected} className={walletAddRowClassName} onClick={() => onAdd([connected])}>
          <span className="flex min-w-0 flex-wrap items-center gap-x-1">
            <span>Add connected wallet</span>
            <span className="truncate font-mono">({truncateHex(connected, 6)})</span>
          </span>
          <IconPlus className="mx-2 size-4 shrink-0" aria-hidden="true" />
        </button>
      ) : null}
      {isAdding ? (
        <div id={addFormId}>
          <WalletAddForm
            connected={connected}
            availableWallets={availableWallets}
            walletNames={walletNames}
            onAdd={onAdd}
          />
        </div>
      ) : null}
      {wallets.length ? (
        <ul className="max-h-48 divide-y divide-border overflow-y-auto">
          {wallets.map((wallet) => (
            <li key={wallet} className="flex min-h-12 items-center gap-2 px-3 py-2 text-sm">
              {onRename ? (
                <EditablePortfolioName
                  name={walletNames[wallet] ?? ''}
                  fieldLabel="Wallet name"
                  editLabel={`Edit wallet name for ${wallet}`}
                  onRename={(name) => onRename(wallet, name)}
                >
                  <PortfolioWalletLabel
                    wallet={wallet}
                    name={walletNames[wallet]}
                    className="block h-8 truncate pr-9 font-mono leading-8"
                  />
                </EditablePortfolioName>
              ) : (
                <PortfolioWalletLabel
                  wallet={wallet}
                  name={walletNames[wallet]}
                  className="min-w-0 flex-1 truncate font-mono"
                />
              )}
              <button
                type="button"
                aria-label={`Copy wallet address ${wallet}`}
                title="Copy wallet address"
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => void copyWalletAddress(wallet)}
              >
                <IconCopy className="size-4" aria-hidden="true" />
              </button>
              {wallet === connected ? <span className="shrink-0 text-text-secondary">Connected wallet</span> : null}
              <button
                type="button"
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
                aria-label={`Remove ${wallet}`}
                onClick={() => onRemove(wallet)}
              >
                <IconClose />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

type TUpdateBundle = (id: string, update: (bundle: TPortfolioBundle) => TPortfolioBundle) => void

function PortfolioWalletEditor({
  connected,
  bundle,
  bundles,
  savedWallets,
  walletNames,
  isDraft,
  addBundleButton,
  onSelectBundle,
  onUpdateBundle,
  onDelete,
  onClose
}: {
  connected: Address | null
  bundle: TPortfolioBundle
  bundles: TPortfolioBundle[]
  savedWallets: Address[]
  walletNames: TWalletNames
  isDraft: boolean
  addBundleButton: ReactNode
  onSelectBundle: (id: string) => void
  onUpdateBundle: TUpdateBundle
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const addToBundle = useCallback(
    (wallets: Address[]) => {
      if (!wallets.length) return
      if (prependNewWallets(bundle.wallets, wallets).length > MAX_BUNDLE_WALLETS) {
        toast({ content: `A bundle can have up to ${MAX_BUNDLE_WALLETS} wallets.`, type: 'error' })
        return
      }
      onUpdateBundle(bundle.id, (current) => {
        const nextWallets = prependNewWallets(current.wallets, wallets)
        return nextWallets.length > MAX_BUNDLE_WALLETS ? current : { ...current, wallets: nextWallets }
      })
    },
    [bundle.id, bundle.wallets, onUpdateBundle]
  )

  return (
    <>
      <div className="flex items-center gap-2">
        <EditablePortfolioName
          name={bundle.name}
          fieldLabel="Bundle name"
          editLabel="Edit bundle name"
          initiallyEditing={isDraft}
          selector
          onRename={(name) => {
            if (name) onUpdateBundle(bundle.id, (current) => ({ ...current, name }))
          }}
        >
          <PortfolioDropdown
            label={bundle.name}
            ariaLabel="Bundle to edit"
            value={bundle.id}
            onChange={onSelectBundle}
            groups={[
              {
                options: (isDraft ? [bundle, ...bundles] : bundles).map(({ id, name }) => ({ value: id, label: name }))
              }
            ]}
            align="start"
            buttonClassName="w-full [&>span]:pr-10"
            variant="field"
          />
        </EditablePortfolioName>
        {addBundleButton}
      </div>
      <PortfolioWalletList
        wallets={bundle.wallets}
        walletNames={walletNames}
        connected={connected}
        savedWallets={savedWallets}
        onAdd={addToBundle}
        onRemove={(wallet) =>
          onUpdateBundle(bundle.id, (current) => ({
            ...current,
            wallets: current.wallets.filter((address) => address !== wallet)
          }))
        }
      />
      {isDraft ? (
        <Button type="button" variant="outlined" className="self-end px-3!" onClick={onClose}>
          Cancel
        </Button>
      ) : (
        <BundleActions bundle={bundle} onDelete={onDelete}>
          <Button type="button" className="ml-auto px-3!" onClick={onClose}>
            Done
          </Button>
        </BundleActions>
      )}
    </>
  )
}

type TPortfolioWalletDialogProps = {
  anchor: HTMLButtonElement | null
  centered: boolean
  dialogId: string
  connected: Address | null
  bundles: TPortfolioBundle[]
  savedWallets: Address[]
  walletNames: TWalletNames
  initialBundleId?: string
  onAddWallets: (wallets: Address[]) => void
  onRemoveWallet: (wallet: Address) => void
  onRenameWallet: (wallet: Address, name: string) => void
  onCreateBundle: (bundle: TPortfolioBundle) => void
  onUpdateBundle: TUpdateBundle
  onDelete: (bundleId: string) => void
  onClose: () => void
}

function BundleActions({
  bundle,
  onDelete,
  children
}: {
  bundle: TPortfolioBundle
  onDelete: (bundleId: string) => void
  children: ReactNode
}) {
  const [copied, setCopied] = useState(false)
  const [manualLink, setManualLink] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const actionButtonClassName = cl(toolbarButtonClassName, 'px-2 sm:px-3')

  async function copyLink() {
    const link = createBundleShareUrl(window.location.origin, bundle)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setManualLink('')
    } catch {
      setCopied(false)
      setManualLink(link)
    }
  }

  return (
    <div>
      {confirmDelete ? (
        <p role="status" className="break-words text-sm text-text-secondary">
          Delete “{bundle.name}” from saved bundles?
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        {confirmDelete ? (
          <button type="button" className={actionButtonClassName} onClick={() => setConfirmDelete(false)}>
            Keep bundle
          </button>
        ) : bundle.wallets.length > 0 && bundle.wallets.length <= MAX_BUNDLE_WALLETS ? (
          <button type="button" className={actionButtonClassName} onClick={() => void copyLink()}>
            Copy share link
          </button>
        ) : null}
        <button
          type="button"
          className={actionButtonClassName}
          onClick={() => {
            if (confirmDelete) onDelete(bundle.id)
            else setConfirmDelete(true)
          }}
        >
          {confirmDelete ? 'Confirm delete' : 'Delete bundle'}
        </button>
        {children}
      </div>
      {!confirmDelete && bundle.wallets.length ? (
        <p role="status" className="text-sm text-text-secondary">
          {copied ? 'Link copied' : manualLink ? 'Copy the link below.' : null}
        </p>
      ) : null}
      {manualLink && !confirmDelete && bundle.wallets.length ? (
        <input
          aria-label="Bundle share link"
          className="w-full rounded-md border border-border bg-app px-3 py-2 text-sm"
          readOnly
          value={manualLink}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
    </div>
  )
}

export function PortfolioWalletDialog({
  anchor,
  centered,
  dialogId,
  connected,
  bundles,
  savedWallets,
  walletNames,
  initialBundleId,
  onAddWallets,
  onRemoveWallet,
  onRenameWallet,
  onCreateBundle,
  onUpdateBundle,
  onDelete,
  onClose
}: TPortfolioWalletDialogProps) {
  const { isOpen: isWalletDrawerOpen } = useWalletDrawer()
  const dropdownRoot = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ top: 0, right: 0 })
  const [selectedBundleId, setSelectedBundleId] = useState(initialBundleId ?? bundles[0]?.id)
  const [draftBundle, setDraftBundle] = useState<TPortfolioBundle>()
  const draftBundleRef = useRef<TPortfolioBundle | undefined>(undefined)
  const changeDraft = useCallback((next: TPortfolioBundle | undefined) => {
    draftBundleRef.current = next
    setDraftBundle(next)
  }, [])
  const bundle = draftBundle ?? bundles.find(({ id }) => id === selectedBundleId) ?? bundles[0]

  useLayoutEffect(() => {
    if (!anchor) return
    const placePanel = () => {
      const { bottom, right } = anchor.getBoundingClientRect()
      const next = { top: bottom + 8, right: window.innerWidth - right }
      setPosition((current) => (current.top === next.top && current.right === next.right ? current : next))
    }

    placePanel()
    const observer = new ResizeObserver(placePanel)
    observer.observe(anchor)
    window.addEventListener('resize', placePanel)
    window.addEventListener('scroll', placePanel, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', placePanel)
      window.removeEventListener('scroll', placePanel, true)
    }
  }, [anchor])

  const updateEditedBundle = useCallback<TUpdateBundle>(
    (id, update) => {
      const draft = draftBundleRef.current
      if (draft?.id !== id) {
        onUpdateBundle(id, update)
        return
      }
      const next = update(draft)
      if (!next.wallets.length) {
        changeDraft(next)
        return
      }
      onCreateBundle(next)
      setSelectedBundleId(id)
      changeDraft(undefined)
    },
    [changeDraft, onCreateBundle, onUpdateBundle]
  )

  const addBundleButton = (
    <button
      type="button"
      aria-label="New bundle"
      title="New bundle"
      className={cl(
        portfolioFieldButtonClassName,
        'w-11 shrink-0 justify-center disabled:cursor-not-allowed disabled:opacity-40'
      )}
      disabled={Boolean(draftBundle)}
      onClick={() => changeDraft({ id: crypto.randomUUID(), name: 'New bundle', wallets: [] })}
    >
      <IconPlus className="size-4" aria-hidden="true" />
    </button>
  )

  return (
    <WalletSurface
      title="Manage wallets"
      dialogId={dialogId}
      triggerSelector="[data-portfolio-wallet-trigger]"
      isOpen
      hideHeader
      placement={centered ? 'centered' : 'responsive'}
      suspended={isWalletDrawerOpen}
      restoreFocus={!isWalletDrawerOpen}
      onClose={onClose}
      desktopTop={`clamp(0.5rem, ${position.top}px, 100svh - 10rem)`}
      desktopRight={`clamp(1rem, ${position.right}px, 100vw - var(--wallet-ui-desktop-width) - 1rem)`}
      desktopWidth="min(28rem, 100vw - 2rem)"
    >
      <div ref={dropdownRoot}>
        <Portal.Group target={dropdownRoot}>
          <TabGroup defaultIndex={initialBundleId ? 1 : 0} className="flex flex-col gap-4">
            <TabList aria-label="Manage wallets" className="flex gap-1 rounded-lg border border-border bg-app p-1">
              {['Wallets', 'Bundles'].map((tab) => (
                <Tab
                  key={tab}
                  className="min-h-9 flex-1 cursor-pointer rounded-md border border-transparent px-2 text-sm text-text-secondary focus-visible:outline-2 focus-visible:outline-primary data-selected:border-border data-selected:bg-surface data-selected:font-semibold data-selected:text-text-primary"
                >
                  {tab}
                </Tab>
              ))}
            </TabList>
            <TabPanels>
              <TabPanel unmount={false} className="flex flex-col gap-4">
                <PortfolioWalletList
                  connected={connected}
                  wallets={savedWallets}
                  walletNames={walletNames}
                  onAdd={onAddWallets}
                  onRemove={onRemoveWallet}
                  onRename={onRenameWallet}
                />
                <Button type="button" className="self-end px-3!" onClick={onClose}>
                  Done
                </Button>
              </TabPanel>
              <TabPanel unmount={false} className="flex flex-col gap-4">
                {bundle ? (
                  <PortfolioWalletEditor
                    key={bundle.id}
                    connected={connected}
                    bundle={bundle}
                    bundles={bundles}
                    savedWallets={savedWallets}
                    walletNames={walletNames}
                    isDraft={Boolean(draftBundle)}
                    addBundleButton={addBundleButton}
                    onSelectBundle={(id) => {
                      if (id === draftBundle?.id) return
                      setSelectedBundleId(id)
                      changeDraft(undefined)
                    }}
                    onUpdateBundle={updateEditedBundle}
                    onDelete={onDelete}
                    onClose={draftBundle ? () => changeDraft(undefined) : onClose}
                  />
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <p className="flex-1 text-sm text-text-secondary">No bundles yet</p>
                      {addBundleButton}
                    </div>
                    <Button type="button" className="self-end px-3!" onClick={onClose}>
                      Done
                    </Button>
                  </>
                )}
              </TabPanel>
            </TabPanels>
          </TabGroup>
        </Portal.Group>
      </div>
    </WalletSurface>
  )
}
